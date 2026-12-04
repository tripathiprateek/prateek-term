'use strict';
/**
 * The labs endpoint (labs.<domain>): where remote lab agents dial in. That
 * hostname bypasses Cloudflare Access, so anyone on the internet can reach this
 * server; the lab key is the only thing that lets a request through.
 *
 *  - Every request needs exactly "Authorization: Bearer <lab key>". Without a
 *    valid key the answer is 401 "Unauthorized", whatever the path, so paths
 *    cannot be probed and nothing says whether a lab exists.
 *  - With a key: GET /agent.tgz (the agent package), GET /install.sh, and the
 *    WebSocket upgrade at /agent. The install script is served with that same
 *    key written into it (install.sh's '@HUB_LAB_KEY@' slot), so the install
 *    command pipes it straight to `sudo bash` and the key never passes through
 *    sudo (sudo logs the environment it preserves). Anything else is 404. A package that has not
 *    been built is 404 "agent package not built".
 *  - Rate limit: 10 failed keys in a minute from one address (cf-connecting-ip,
 *    else the socket's) and that address gets 429 for 5 minutes, valid key or not.
 *  - An upgraded socket must send a valid hello within 10 s, or it is closed
 *    4002. A protocol other than 1 is closed 4001, and the lab keeps an offline
 *    stub link whose info().refused is 'protocol' ("agent too old/new").
 *  - A valid hello makes a LabLink (lab-link.js), replacing any link the lab
 *    already had. onChange(labId) fires when a lab goes online or offline, and
 *    labs.touch(labId) runs on hello and on close, so lastSeen is "offline since".
 *  - drop(labId) closes the lab's socket (4003) and forgets its link; the hub
 *    calls it after the lab's key is rotated or the lab is removed.
 *  - Logs carry a lab id and a reason only: never a key, its hash, or headers.
 */

const http = require('http');
const { createRemoteLink, checkLabFrame, MAX_FRAME } = require('./lab-link');

const PROTOCOL = 1;
const HELLO_MS = 10000;
const BEARER_RE = /^Bearer ([^\s]+)$/;
const KEY_SLOT = "'@HUB_LAB_KEY@'"; // install.sh's placeholder, quotes included
const KEY_CHARS = /^[A-Za-z0-9_-]{16,256}$/; // base64url, as labs.js makes keys: safe inside single quotes
const MAX_VERSION_CHARS = 64;
const MAX_WAITING = 4; // sockets per lab that may be waiting to say hello at once
const CLOSE_GRACE_MS = 1000; // how long a closing socket may take to answer before it is cut
const OPEN = 1; // WebSocket.OPEN
const TEXT = 'text/plain; charset=utf-8';

/**
 * Failed-auth counting per address: max failures in windowMs blocks it for
 * blockMs. The map is pruned of expired entries and never exceeds maxEntries.
 */
function createFailureLimit({ now = Date.now, max = 10, windowMs = 60000, blockMs = 300000, maxEntries = 10000 } = {}) {
  const seen = new Map(); // address -> {count, since, until}
  const live = (e, t) => (e.until ? t < e.until : t - e.since < windowMs);

  function prune(t) {
    for (const [k, e] of seen) if (!live(e, t)) seen.delete(k);
    if (seen.size < maxEntries) return;
    const victim = [...seen].find(([, e]) => !e.until) || seen.entries().next().value;
    seen.delete(victim[0]);
  }

  return {
    blocked(addr) {
      const e = seen.get(addr);
      if (!e || !e.until) return false;
      if (now() < e.until) return true;
      seen.delete(addr);
      return false;
    },
    /** @returns {boolean} true when this failure blocked the address. */
    fail(addr) {
      const t = now();
      let e = seen.get(addr);
      if (e && !live(e, t)) { seen.delete(addr); e = null; }
      if (!e) {
        if (seen.size >= maxEntries) prune(t);
        e = { count: 0, since: t, until: 0 };
        seen.set(addr, e);
      }
      e.count += 1;
      if (e.count >= max && !e.until) e.until = t + blockMs;
      return e.until > 0;
    },
    size: () => seen.size,
  };
}

/** A lab whose agent's hello was refused (R5): offline, and says why. */
function refusedLink(name, agentVersion) {
  const no = async () => { throw new Error(`Lab ${name} runs an agent this hub cannot talk to (too old or too new).`); };
  return {
    call: no,
    close() {},
    agentCall: no,
    dropPerson() {},
    onEvent() {},
    online: () => false,
    info: () => ({ agentVersion, refused: 'protocol' }),
    replace() {},
  };
}

const pathOf = (req) => String(req.url || '').split('?')[0];
const addressOf = (req) => String(req.headers['cf-connecting-ip'] || req.socket.remoteAddress || 'unknown');
const versionOf = (hello) => (typeof hello.agentVersion === 'string' ? hello.agentVersion.slice(0, MAX_VERSION_CHARS) : null);

/** Refuse an upgrade on the raw socket, before any WebSocket handshake. */
function refuseUpgrade(socket, status, text) {
  const body = Buffer.from(text);
  socket.once('finish', () => socket.destroy()); // as ws's abortHandshake: destroy once the answer is written
  try {
    socket.end(`HTTP/1.1 ${status} ${http.STATUS_CODES[status]}\r\nContent-Type: ${TEXT}\r\n`
      + `Content-Length: ${body.length}\r\nConnection: close\r\n\r\n${text}`);
  } catch { socket.destroy(); }
}

/** Close with a code the agent can read, and cut the socket if it has not closed within the grace. */
function closeSoon(ws, code, reason) {
  const cut = setTimeout(() => ws.terminate(), CLOSE_GRACE_MS);
  cut.unref?.();
  ws.once('close', () => clearTimeout(cut));
  ws.close(code, reason);
}

/** @returns {(req) => {status: number, id?: string}} 200 with the lab id, or 401 / 429. */
function createAuthenticator({ labs, limit, log }) {
  return (req) => {
    const addr = addressOf(req);
    if (limit.blocked(addr)) return { status: 429 };
    const m = BEARER_RE.exec(String(req.headers.authorization || ''));
    let id = null;
    try { id = m ? labs.verifyKey(m[1]) : null; } catch (e) { log(`[labs] key check failed (${e.name})`); }
    if (id) return { status: 200, id };
    if (limit.fail(addr)) log('[labs] too many bad lab keys from one address; refusing it for 5 minutes');
    return { status: 401 };
  };
}

/** null/undefined from make() means "not built" (404); a throw means it exists but cannot be read (500). */
function sendPackage(res, make, type, log) {
  let body;
  try { body = make(); } catch (e) {
    log(`[labs] could not read the agent package (${e.code || e.name})`);
    res.writeHead(500, { 'content-type': TEXT }).end('agent package unreadable on the hub');
    return;
  }
  if (body === null || body === undefined) { res.writeHead(404, { 'content-type': TEXT }).end('agent package not built'); return; }
  res.writeHead(200, { 'content-type': type, 'cache-control': 'no-store' }).end(body);
}

/** install.sh with this request's key (already verified) in its slot; any other key shape is left out. */
function scriptWithKey(req, installScript) {
  const text = installScript();
  if (text === null || text === undefined) return text;
  const m = BEARER_RE.exec(String(req.headers.authorization || ''));
  const key = m && KEY_CHARS.test(m[1]) ? m[1] : null;
  return key ? String(text).split(KEY_SLOT).join(`'${key}'`) : text;
}

/** The HTTP server: auth first (so paths cannot be probed), then the two files and the /agent upgrade. */
function createServer({ authenticate, tarball, installScript, log, onAgent }) {
  const server = http.createServer((req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    const auth = authenticate(req);
    if (auth.status === 429) { res.writeHead(429, { 'content-type': TEXT }).end('Too many attempts'); return; }
    if (auth.status !== 200) { res.writeHead(401, { 'content-type': TEXT }).end('Unauthorized'); return; }
    const p = pathOf(req);
    if (req.method === 'GET' && p === '/agent.tgz') sendPackage(res, tarball, 'application/gzip', log);
    else if (req.method === 'GET' && p === '/install.sh') sendPackage(res, () => scriptWithKey(req, installScript), 'text/x-shellscript; charset=utf-8', log);
    else res.writeHead(404, { 'content-type': TEXT }).end('not found');
  });
  server.on('upgrade', (req, socket, head) => {
    socket.on('error', () => {}); // a reset mid-handshake must not crash the hub
    const auth = authenticate(req);
    if (auth.status === 429) { refuseUpgrade(socket, 429, 'Too many attempts'); return; }
    if (auth.status !== 200) { refuseUpgrade(socket, 401, 'Unauthorized'); return; }
    if (pathOf(req) !== '/agent') { refuseUpgrade(socket, 404, 'not found'); return; }
    onAgent(req, socket, head, auth.id);
  });
  return server;
}

/**
 * @param {{labs: object, log?: Function, tarball: () => Buffer|null, installScript: () => string|null,
 *   now?: () => number, helloMs?: number, pingMs?: number, WebSocketServer?: Function}} deps
 * @returns {{server: http.Server, links: Map<string, object>, onChange: (fn) => void, drop: (labId: string) => void}}
 */
function createLabEndpoint({
  labs, log = () => {}, tarball, installScript, now = Date.now, helloMs = HELLO_MS, pingMs,
  WebSocketServer = require('ws').WebSocketServer,
}) {
  const links = new Map(); // labId -> LabLink (a live link, an offline one, or a refused stub)
  const sockets = new Map(); // labId -> the ws behind its current link
  const waiting = new Map(); // labId -> Map<ws, settle> of sockets that have not said hello yet
  const handlers = [];
  const limit = createFailureLimit({ now });
  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_FRAME });

  const fire = (labId) => {
    for (const fn of handlers) {
      try { fn(labId); } catch (e) { log(`[labs] an onChange listener failed: ${e.message}`); }
    }
  };
  const touch = (labId) => {
    try { labs.touch(labId); } catch (e) { log(`[labs] ${labId}: could not record lastSeen (${e.name})`); }
  };

  const authenticate = createAuthenticator({ labs, limit, log });
  const server = createServer({ authenticate, tarball, installScript, log, onAgent: (req, socket, head, labId) => {
    if ((waiting.get(labId)?.size || 0) >= MAX_WAITING) {
      log(`[labs] ${labId}: refused a connection (too many waiting to say hello)`);
      refuseUpgrade(socket, 429, 'Too many connections');
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => awaitHello(ws, labId));
  } });

  /**
   * The first frame must be a hello; anything else, or silence, closes 4002.
   * Settled once: after a timeout, a refusal or drop(), a late frame on the
   * closing socket is ignored (a stale hello must never replace a live link).
   */
  function awaitHello(ws, labId) {
    if (!waiting.has(labId)) waiting.set(labId, new Map());
    const set = waiting.get(labId);
    if (set.size >= MAX_WAITING) { ws.terminate(); return; }
    let settled = false;
    const settle = () => {
      if (settled) return false;
      settled = true;
      clearTimeout(timer);
      ws.off('message', onFirst);
      set.delete(ws);
      if (!set.size && waiting.get(labId) === set) waiting.delete(labId);
      return true;
    };
    const refuse = (why) => { log(`[labs] ${labId}: closed before hello (${why})`); closeSoon(ws, 4002, 'hello required'); };
    const timer = setTimeout(() => { if (settle()) refuse('no hello in time'); }, helloMs);
    function onFirst(raw, isBinary) {
      if (!settle()) return;
      let f = null;
      try { f = isBinary ? null : JSON.parse(String(raw)); } catch { f = null; }
      if (!checkLabFrame(f).ok || f.t !== 'hello') { refuse('first frame was not a hello'); return; }
      if (f.protocol !== PROTOCOL) refuseProtocol(ws, labId, f);
      else accept(ws, labId, f);
    }
    ws.on('error', () => {}); // the link takes over error handling once it exists
    ws.once('close', settle);
    ws.on('message', onFirst);
    set.set(ws, settle); // drop() disarms a socket still waiting
  }

  /** Replace whatever link the lab has now with next (Review Focus 2). */
  function install(labId, next, ws) {
    const old = links.get(labId);
    if (old && old.online()) old.replace();
    links.set(labId, next);
    if (ws) sockets.set(labId, ws); else sockets.delete(labId);
    fire(labId);
  }

  /** A lab with an online link keeps it; otherwise the lab shows the refusal (R5). */
  function refuseProtocol(ws, labId, hello) {
    if (ws.readyState !== OPEN) return;
    log(`[labs] ${labId}: refused an agent speaking protocol ${hello.protocol}`);
    closeSoon(ws, 4001, 'protocol 1 required');
    const lab = labs.get(labId);
    const current = links.get(labId);
    if (!lab || (current && current.online())) return;
    touch(labId);
    install(labId, refusedLink(lab.name, versionOf(hello)), null);
  }

  function accept(ws, labId, hello) {
    if (ws.readyState !== OPEN) return;
    const lab = labs.get(labId);
    if (!lab) { closeSoon(ws, 4003, 'dropped'); return; } // removed while it was saying hello
    touch(labId);
    const link = createRemoteLink({ ws, lab: { id: labId, name: lab.name }, log, pingMs, agentVersion: versionOf(hello) });
    install(labId, link, ws);
    log(`[labs] ${labId} online`);
    ws.on('close', () => {
      if (links.get(labId) !== link) return; // replaced or dropped: the newer state already reported
      touch(labId);
      fire(labId);
    });
  }

  /** Forget the lab's link at once: it goes inert now, and its socket is cut within the grace. */
  function drop(labId) {
    for (const [ws, settle] of [...(waiting.get(labId) || [])]) { settle(); ws.terminate(); }
    waiting.delete(labId);
    const ws = sockets.get(labId);
    const link = links.get(labId);
    sockets.delete(labId);
    links.delete(labId);
    if (ws) closeSoon(ws, 4003, 'dropped');
    if (link) link.replace(); // offline now: pending calls fail, later frames are ignored; the close above keeps 4003
    touch(labId);
    if (link || ws) fire(labId);
  }

  return { server, links, onChange: (fn) => { handlers.push(fn); }, drop };
}

module.exports = { createLabEndpoint, createFailureLimit };
