'use strict';
/**
 * The hub, assembled (multi-lab Phase 2): what server.js main() runs, built
 * without process env, real PTYs or listening, so a test can build the very
 * same thing with a fake spawn and a fake Access check.
 *
 *  - The local lab ("local") is the hub's own devices: its rpc and agent are
 *    built with members: null and lab: null (membership and the lab name live
 *    in hub-rpc / labs), and reached through a local LabLink like any lab.
 *  - One Map of links, shared by hub-rpc, hub-agent and the labs endpoint:
 *    "local" plus every remote lab the endpoint has seen.
 *  - Pages (web server /ws) talk to hub-rpc; MCP talks to hub-agent; remote lab
 *    agents dial the labs endpoint (its own server, LABS_PORT).
 *  - Someone leaving a lab loses what they had open there: the local lab's
 *    member list ends their pages' ids, terminals, serial ports and agent
 *    sessions and releases their reservations; a remote lab's does the same at
 *    the hub and tells the lab (which releases its own reservations).
 *  - Nothing here logs a key, a key hash or a password.
 */

const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');
const { createSessionManager } = require('../main/session-manager');
const { createUserStore } = require('./user-store');
const { createRpc } = require('./rpc');
const { createAgent } = require('./agent');
const { createMembers } = require('./members');
const { createReservations } = require('./reservations');
const { createLab } = require('./lab');
const { createLabs, LOCAL } = require('./labs');
const { createLocalLink, MAX_FRAME } = require('./lab-link');
const { createLabEndpoint } = require('./lab-endpoint');
const { createHubRpc } = require('./hub-rpc');
const { createHubAgent } = require('./hub-agent');
const { createMcpHttpServer } = require('./mcp-http');
const { createWebServer, buildCommand } = require('./server');

const adminList = (env) => String(env.ADMIN_EMAILS || '').split(',');

/**
 * The serial ports on the hub, or null. No SerialPort means serial is off, and
 * whoever loaded the module already logged why (server.js loadSerialPort).
 */
function makeSerial({ SerialPort, store, reservations, log }) {
  if (!SerialPort) return null;
  try {
    return require('./serial').createSerial({ SerialPort, store, reservations, log });
  } catch (e) { log(`[serial] off: ${e.message}`); return null; }
}

/**
 * The hub's own lab: today's single-lab objects (members, reservations, lab
 * name, serial), an rpc and an agent for them, and the local link around both.
 * Its events (rpc broadcasts, reservation changes) go out through the link, so
 * only pages with this lab selected, and in it, see them.
 */
function buildLocalLab({ dataDir, env, spawn, platform, log, SerialPort, onRemoved }) {
  const tempKeyDir = path.join(dataDir, 'tmp');
  fs.mkdirSync(tempKeyDir, { recursive: true, mode: 0o700 });
  const shared = (name) => path.join(dataDir, 'shared', name);
  const sessions = createSessionManager({ spawn, log });
  const store = createUserStore(dataDir, { sharedProfiles: true });
  const members = createMembers(shared('members.json'), { hubAdmins: adminList(env), onRemoved });
  if (!env.ADMIN_EMAILS && !fs.existsSync(shared('members.json'))) {
    log(`[members] no ${shared('members.json')} and no ADMIN_EMAILS: nobody can use the lab until one is set`);
  }
  let link = null;
  const emit = (ch, payload) => { if (link) link.emit(null, ch, payload); };
  const reservations = createReservations(shared('reservations.json'), {
    isAdmin: members.isAdmin, onChange: (list) => emit('reservations:changed', list),
  });
  const lab = createLab(shared('lab.json'), { defaultName: env.LAB_NAME || 'Lab', isAdmin: members.isAdmin });
  const serial = makeSerial({ SerialPort, store, reservations, log });
  const common = {
    sessions, store, reservations, lab: null, members: null, platform, env, log,
    buildCommand: (profile) => buildCommand(profile, tempKeyDir),
  };
  const rpc = createRpc({ ...common, serial, broadcast: (ch, payload) => emit(ch, payload) });
  const agent = createAgent({ ...common, idPrefix: `${LOCAL}:` });
  link = createLocalLink({ rpc, agent });
  return { sessions, store, members, reservations, lab, rpc, agent, link };
}

/**
 * The browser pages on /ws: each socket is one connection {id, email, owner}
 * whose calls go to the router (hub-rpc). broadcast reaches every open page.
 */
function createPages({ log }) {
  const open = new Map(); // conn id -> owner
  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_FRAME });
  let router = null;
  let nextConn = 0;

  function serve(ws, email) {
    const id = `ws-${++nextConn}`;
    const owner = {
      id,
      isDestroyed: () => ws.readyState !== ws.OPEN,
      send: (ch, payload) => { if (ws.readyState === ws.OPEN) ws.send(JSON.stringify({ t: 'event', ch, payload })); },
    };
    const conn = { id, email, owner };
    const reply = (msg, body) => { if (msg.id != null && ws.readyState === ws.OPEN) ws.send(JSON.stringify({ t: 'reply', id: msg.id, ...body })); };
    open.set(id, owner);
    log(`[web] ${email} connected (${id})`);
    owner.send('web:identity', { email });
    ws.on('message', async (raw) => {
      let msg;
      try { msg = JSON.parse(raw); } catch { return; }
      if (!msg || msg.t !== 'call') return;
      try {
        const value = await router.handle(conn, String(msg.ch), msg.args);
        reply(msg, { ok: true, value: value === undefined ? null : value });
      } catch (e) {
        reply(msg, { ok: false, error: e.message });
      }
    });
    ws.on('close', () => { open.delete(id); router.close(conn); log(`[web] ${email} disconnected (${id})`); });
  }

  return {
    onSocket: (req, socket, head, email) => wss.handleUpgrade(req, socket, head, (ws) => serve(ws, email)),
    broadcast: (ch, payload) => { for (const o of open.values()) o.send(ch, payload); },
    setRouter: (r) => { router = r; },
    closeAll: () => { for (const ws of wss.clients) ws.terminate(); },
  };
}

/** The lab agent package files (Task 9 builds them), read on each request; missing is null (404). */
function packageFile(file, encoding) {
  return () => {
    try { return fs.readFileSync(file, encoding); } catch (e) {
      if (e.code === 'ENOENT') return null;
      throw e;
    }
  };
}

/** The MCP endpoint over hub-agent; service tokens are read from DATA_DIR on every request. */
function createMcp({ dataDir, identify, agent, log }) {
  const tokensFile = path.join(dataDir, 'service-tokens.json');
  const serviceTokens = () => {
    try { return JSON.parse(fs.readFileSync(tokensFile, 'utf8')); } catch (e) {
      if (e.code !== 'ENOENT') log(`[mcp] cannot read ${tokensFile} (${e.name})`);
      return {};
    }
  };
  return createMcpHttpServer({ identify, serviceTokens, agent, log });
}

const closeServer = (server) => new Promise((resolve) => {
  if (!server || !server.listening) { resolve(); return; }
  server.close(() => resolve());
  server.closeAllConnections();
});

/**
 * @param {{dataDir: string, env?: Record<string, string|undefined>, spawn: Function, platform: object,
 *   log?: Function, SerialPort?: Function|null, identify: (req) => Promise<{ok, email?, reason?}>,
 *   mcpIdentify?: ((req) => Promise<object>)|null}} deps
 *   mcpIdentify null: no MCP endpoint.
 * @returns {{web, labsServer, mcp, labs, links, hubRpc, mcpAgent, close: () => Promise<void>}}
 *   Nothing listens yet: the caller listens web, labsServer and mcp (when not null).
 */
function buildHub({ dataDir, env = process.env, spawn, platform, log = () => {}, SerialPort = null, identify, mcpIdentify = null }) {
  const local = buildLocalLab({ dataDir, env, spawn, platform, log, SerialPort, onRemoved: (email) => leaveLocal(email) });
  const labs = createLabs({
    dataDir, hubAdmins: adminList(env), localLab: local.lab, localMembers: local.members, log,
    onRemovedMember: (labId, email) => leaveRemote(labId, email),
  });
  const agentDir = path.join(dataDir, 'lab-agent');
  const endpoint = createLabEndpoint({
    labs, log, tarball: packageFile(path.join(agentDir, 'agent.tgz')), installScript: packageFile(path.join(agentDir, 'install.sh'), 'utf8'),
  });
  const { links } = endpoint; // THE map of links: the endpoint's remote labs, plus local
  links.set(LOCAL, local.link);
  const pages = createPages({ log });
  const hubRpc = createHubRpc({ labs, links, localRpc: local.rpc, store: local.store, log, broadcast: pages.broadcast, drop: endpoint.drop, env });
  pages.setRouter(hubRpc);
  endpoint.onChange(() => hubRpc.labsChanged());
  const mcpAgent = createHubAgent({ labs, links, store: local.store, log });

  function leaveLocal(email) {
    hubRpc.dropPerson(LOCAL, email);
    local.link.dropPerson(email); // the local rpc (terminals, serial) and agent (sessions)
    local.reservations.releaseHolder(email);
  }
  function leaveRemote(labId, email) {
    hubRpc.dropPerson(labId, email);
    const link = links.get(labId);
    if (link) link.dropPerson(email); // the lab ends their things and releases their reservations
  }

  const web = createWebServer({ identify, onSocket: pages.onSocket });
  const mcp = mcpIdentify ? createMcp({ dataDir, identify: mcpIdentify, agent: mcpAgent, log }) : null;
  async function close() {
    for (const id of [...links.keys()]) if (id !== LOCAL) endpoint.drop(id);
    local.agent.closeAll();
    local.sessions.killAll();
    pages.closeAll();
    await Promise.all([web, endpoint.server, mcp].map(closeServer));
  }
  return { web, labsServer: endpoint.server, mcp, labs, links, hubRpc, mcpAgent, close };
}

module.exports = { buildHub };
