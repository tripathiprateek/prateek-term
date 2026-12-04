'use strict';
/**
 * The lab agent: one lab's terminals, serial ports, reservations and MCP tools,
 * run on a machine at that lab. It serves nothing. It dials OUT to the hub
 * (HUB_URL/agent, Authorization: Bearer LAB_KEY), says hello, and answers the
 * hub's frames. The wire protocol and the hub's end are in lab-link.js.
 *
 * Rules:
 *  - It trusts the hub to say who is calling. Every call carries
 *    as {email, admin, localShell}: as.admin is the reservations admin check, and
 *    a local terminal needs LAB_LOCAL_SHELL=on here AND as.localShell !== false.
 *    It does no member checks of its own (members: null, lab: null).
 *  - A dropped hub connection ends every terminal, serial port and agent session
 *    opened through it. There is no resume.
 *  - It reconnects with backoff: 1 s doubling to 60 s, ±20% jitter, and starts
 *    again from 1 s after a welcome.
 *  - The lab key is never logged and never reaches a child process's environment.
 *  - Frames over 1 MiB are not sent: an event is dropped, and a reply becomes an error.
 *
 * Config (environment): HUB_URL (default wss://labs.prateek.uk), LAB_KEY
 * (required), DATA_DIR (default ~/.prateek-lab), LAB_LOCAL_SHELL ('on' or anything else).
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { MAX_FRAME } = require('./lab-link');

const PROTOCOL = 1;
const AGENT_VERSION = require('./package.json').version;
const DEFAULT_HUB = 'wss://labs.prateek.uk';
const OPEN = 1; // WebSocket.OPEN
const WATCHDOG_MS = 50000; // 2.5 x the hub's 20 s ping
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const lower = (s) => String(s || '').trim().toLowerCase();

/** isAdmin and localShell for this lab, from what the hub last said about each person. */
function labRules({ asCache, env }) {
  return {
    isAdmin: (email) => asCache.get(lower(email))?.admin === true,
    localShell: (email) => env.LAB_LOCAL_SHELL === 'on' && asCache.get(lower(email))?.localShell !== false,
  };
}

/** Reconnect delay for the nth attempt in a row (0-based): firstMs doubling to maxMs, ± jitter. */
function backoffDelay(attempt, { firstMs = 1000, maxMs = 60000, jitter = 0.2, random = Math.random } = {}) {
  const base = Math.min(firstMs * 2 ** Math.min(attempt, 30), maxMs);
  return Math.round(base * (1 - jitter + 2 * jitter * random()));
}

/**
 * The lab's end of one hub connection. rpc is built once per agent process;
 * makeAgent(labId) builds the MCP agent when the hub's welcome names this lab.
 * Watchdog: no frame from the hub for watchdogMs (2.5 x its 20 s ping) means a
 * silent half-open connection, so the socket is terminated and 'close' reconnects.
 * @returns {{broadcast: (ch, payload) => void}}
 */
function startLabRuntime({ ws, rpc, makeAgent, asCache, reservations = null, log = () => {}, onWelcome = () => {}, watchdogMs = WATCHDOG_MS }) {
  const conns = new Map(); // hub connection id -> c, one stable object per conn
  let agent = null;
  let ended = false;
  let watchdog = null;
  const listen = () => {
    clearTimeout(watchdog);
    watchdog = setTimeout(() => {
      log(`[lab] nothing from the hub in ${(watchdogMs / 1000).toFixed(1)} s; dropping the connection`);
      ws.terminate();
    }, watchdogMs);
  };

  function send(frame) {
    if (ended || ws.readyState !== OPEN) return;
    let text = JSON.stringify(frame);
    const bytes = Buffer.byteLength(text);
    if (bytes > MAX_FRAME) {
      log(`[lab] dropped an oversize ${frame.t} frame (${bytes} bytes)`);
      if (frame.t !== 'reply') return;
      text = JSON.stringify({ t: 'reply', id: frame.id, ok: false, error: 'The answer was too large to send to the hub.' });
    }
    try { ws.send(text); } catch (e) { log(`[lab] send failed: ${e.message}`); }
  }

  function connFor(conn, email) {
    let c = conns.get(conn);
    if (!c) {
      let gone = false;
      const owner = {
        id: conn,
        isDestroyed: () => gone || ended,
        send: (ch, payload) => { if (!gone) send({ t: 'event', conn, ch, payload }); },
        destroy: () => { gone = true; },
      };
      c = { id: conn, email, owner };
      conns.set(conn, c);
    }
    return c;
  }

  async function answer(id, work) {
    try {
      const value = await work();
      send({ t: 'reply', id, ok: true, value: value === undefined ? null : value });
    } catch (e) {
      send({ t: 'reply', id, ok: false, error: String((e && e.message) || e) });
    }
  }

  const caller = (f) => (isObj(f.as) && typeof f.as.email === 'string' && f.as.email ? f.as.email : null);

  function onCall(f) {
    const email = caller(f);
    if (typeof f.conn !== 'string' || typeof f.ch !== 'string' || !email) {
      answer(f.id, () => { throw new Error('Malformed call.'); });
      return;
    }
    answer(f.id, () => rpc.handle(connFor(f.conn, email), f.ch, f.args));
  }

  function onAgent(f) {
    const email = caller(f);
    answer(f.id, () => {
      if (!agent) throw new Error('This lab has not been welcomed by the hub yet.');
      if (typeof f.tool !== 'string' || !email) throw new Error('Malformed agent call.');
      return agent.call(email, f.tool, isObj(f.args) ? f.args : {});
    });
  }

  function closeConn(conn) {
    const c = conns.get(conn);
    if (!c) return;
    conns.delete(conn);
    c.owner.destroy();
    try { rpc.close(c); } catch (e) { log(`[lab] closing ${conn} failed: ${e.message}`); }
  }

  function onWelcomeFrame(f) {
    if (typeof f.labId !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(f.labId)) { log('[lab] dropped a malformed welcome'); return; }
    if (agent) return;
    try { agent = makeAgent(f.labId); } catch (e) { log(`[lab] could not start the MCP agent: ${e.message}`); return; }
    log(`[lab] welcomed by the hub as lab ${f.labId}`);
    onWelcome(f.labId);
  }

  /** Someone left this lab at the hub: what server.js's leave hooks do, plus forgetting their as. */
  function onDrop(email) {
    if (typeof email !== 'string') return;
    asCache.delete(lower(email));
    const steps = [() => rpc.dropPerson(email), () => agent && agent.dropPerson(email), () => reservations && reservations.releaseHolder(email)];
    for (const step of steps) {
      try { step(); } catch (e) { log(`[lab] dropping a person failed: ${e.message}`); }
    }
  }

  function onFrame(f) {
    if (!isObj(f) || typeof f.t !== 'string') { log('[lab] dropped a frame that is not an object'); return; }
    if (caller(f)) {
      // A frame without localShell (a browser keystroke) keeps the last value the hub sent,
      // so it cannot flip a decision made for an MCP call.
      const key = lower(f.as.email);
      const localShell = typeof f.as.localShell === 'boolean' ? f.as.localShell : asCache.get(key)?.localShell !== false;
      asCache.set(key, { admin: f.as.admin === true, localShell });
    }
    const needsId = f.t === 'call' || f.t === 'agent';
    if (needsId && !Number.isInteger(f.id)) { log(`[lab] dropped a ${f.t} frame without an id`); return; }
    switch (f.t) {
      case 'call': return onCall(f);
      case 'agent': return onAgent(f);
      case 'close': return closeConn(f.conn);
      case 'drop': return onDrop(f.email);
      case 'ping': return send({ t: 'pong' });
      case 'welcome': return onWelcomeFrame(f);
      default: log('[lab] dropped a frame of a type the hub does not send'); return undefined;
    }
  }

  listen();
  ws.on('message', (raw) => {
    listen();
    let f;
    try { f = JSON.parse(String(raw)); } catch { log('[lab] dropped a frame that is not JSON'); return; }
    onFrame(f);
  });
  ws.on('close', () => {
    clearTimeout(watchdog);
    if (ended) return;
    ended = true;
    for (const conn of [...conns.keys()]) closeConn(conn);
    if (agent) agent.closeAll();
  });

  return { broadcast: (ch, payload) => send({ t: 'event', conn: null, ch, payload }) };
}

/** The lab's rpc, agent maker, sessions and store: server.js main()'s set, with members: null and lab: null. */
function buildLab({ dataDir, env, spawn, SerialPort, platform, log, asCache }) {
  const { createSessionManager } = require('../main/session-manager');
  const { createUserStore } = require('./user-store');
  const { createRpc } = require('./rpc');
  const { createAgent } = require('./agent');
  const { buildCommand } = require('./server');
  const tempKeyDir = path.join(dataDir, 'tmp');
  fs.mkdirSync(tempKeyDir, { recursive: true, mode: 0o700 });
  const rules = labRules({ asCache, env });
  let runtime = null;
  const broadcast = (ch, payload) => { if (runtime) runtime.broadcast(ch, payload); };
  const sessions = createSessionManager({ spawn, log });
  const store = createUserStore(dataDir, { sharedProfiles: true });
  const reservations = require('./reservations').createReservations(path.join(dataDir, 'shared', 'reservations.json'), {
    isAdmin: rules.isAdmin, onChange: (list) => broadcast('reservations:changed', list),
  });
  const serial = SerialPort ? require('./serial').createSerial({ SerialPort, store, reservations, log }) : null;
  if (!serial) log('[serial] off: serialport is not available');
  const common = { sessions, store, reservations, lab: null, members: null, platform, env, log, buildCommand: (p) => buildCommand(p, tempKeyDir) };
  const rpc = createRpc({ ...common, serial, broadcast, localShell: (c) => rules.localShell(c.email) });
  const makeAgent = (labId) => createAgent({ ...common, localShell: rules.localShell, idPrefix: `${labId}:` });
  return { rpc, makeAgent, sessions, store, reservations, setRuntime: (r) => { runtime = r; } };
}

/**
 * Connect to the hub and keep connecting. Returns {stop()} (a promise that
 * settles when the socket is closed).
 */
function runLabAgent({
  hubUrl = DEFAULT_HUB, key, dataDir, env = {}, WebSocket = require('ws'), spawn = (...a) => require('node-pty').spawn(...a),
  SerialPort = (() => { try { return require('serialport').SerialPort; } catch { return null; } })(), platform = require('../main/platform'), log = () => {}, retry = {}, watchdogMs = WATCHDOG_MS,
}) {
  const safe = (msg) => (key ? String(msg).split(key).join('<key>') : String(msg)); // belt and braces: no log line may carry the key
  const asCache = new Map();
  const childEnv = Object.fromEntries(Object.entries(env).filter(([k]) => k !== 'LAB_KEY')); // never reaches a child
  const lab = buildLab({ dataDir, env: childEnv, spawn, SerialPort, platform, log, asCache });
  const url = `${String(hubUrl).replace(/\/+$/, '')}/agent`;
  let ws = null; let timer = null; let attempt = 0; let stopped = false;

  function schedule() {
    if (stopped) return;
    const delay = backoffDelay(attempt++, retry);
    log(`[lab] reconnecting in ${(delay / 1000).toFixed(1)} s`);
    timer = setTimeout(connect, delay);
  }

  function connect() {
    timer = null;
    if (stopped) return;
    log(safe(`[lab] connecting to ${url}`));
    try {
      ws = new WebSocket(url, { headers: { Authorization: `Bearer ${key}` }, maxPayload: MAX_FRAME });
    } catch (e) {
      ws = null;
      log(safe(`[lab] cannot connect: ${e.message}`));
      schedule();
      return;
    }
    const sock = ws;
    const { rpc, makeAgent, reservations } = lab;
    lab.setRuntime(startLabRuntime({ ws: sock, rpc, makeAgent, reservations, asCache, log, watchdogMs, onWelcome: () => { attempt = 0; } }));
    sock.on('open', () => sock.send(JSON.stringify({ t: 'hello', protocol: PROTOCOL, agentVersion: AGENT_VERSION })));
    sock.on('error', (e) => log(safe(`[lab] connection error: ${e.message}`)));
    sock.on('close', (code) => { log(`[lab] disconnected (code ${code})`); schedule(); });
  }

  connect();
  return {
    stop() {
      stopped = true;
      clearTimeout(timer);
      if (!ws || ws.readyState === 3) return Promise.resolve();
      return new Promise((resolve) => { ws.once('close', resolve); ws.terminate(); });
    },
  };
}

function main() {
  const log = (msg) => process.stderr.write(`${new Date().toISOString()} ${msg}\n`);
  const key = process.env.LAB_KEY;
  if (!key) {
    log('LAB_KEY must be set: the lab key from the install command the hub showed (see the header of src/web/lab-agent.js).');
    process.exit(2);
  }
  delete process.env.LAB_KEY; // nothing started from here may inherit it
  const env = { ...process.env };
  const run = runLabAgent({
    hubUrl: env.HUB_URL || DEFAULT_HUB, key, dataDir: env.DATA_DIR || path.join(os.homedir(), '.prateek-lab'), env, log,
  });
  const stop = () => {
    run.stop().then(() => process.exit(0));
    setTimeout(() => process.exit(0), 3000).unref();
  };
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
}

module.exports = { startLabRuntime, runLabAgent, labRules, backoffDelay, PROTOCOL, AGENT_VERSION };

if (require.main === module) main();
