'use strict';
/**
 * How the hub talks to a lab. Every lab, the hub's own in-process "local" lab
 * and remote labs over WebSocket, is reached through one LabLink:
 *
 *   call(connId, email, channel, args, as, onOpened?) -> Promise<any>
 *                                                            one rpc call for a browser connection;
 *                                                            onOpened(value), if given, runs synchronously
 *                                                            with a successful reply, BEFORE any event
 *                                                            that follows it, so a caller can map a new
 *                                                            id before that id's first output arrives
 *   close(connId)                                            that connection is gone
 *   agentCall(as, tool, args, timeoutMs?) -> Promise<string|any>
 *                                                            one MCP tool call; as = {email, admin, localShell}.
 *                                                            timeoutMs, if given, replaces the tool-based wait
 *                                                            (the hub's internal fan-out uses a short one so a
 *                                                            wedged lab cannot stall the others); the local link
 *                                                            ignores it. A call not answered in time rejects with
 *                                                            an Error whose `timedOut` is true.
 *   dropPerson(email)                                        forget everything held for that person
 *   onEvent(fn)                                              fn(connId | null, ch, payload); null = broadcast
 *   online() -> boolean
 *   info() -> {agentVersion | null, refused | null}          refused is null or 'protocol'
 *
 * This file holds the local link, the remote link (a lab agent's WebSocket,
 * see lab-agent.js for the lab's end) and checkLabFrame, the guard for frames a
 * remote lab sends (lab -> hub only: reply, event, hello, pong). Anything else
 * is refused, and refusal messages never echo what the lab sent.
 *
 * Remote link rules:
 *  - Hub -> lab frames: call {id, conn, ch, args, as}, close {conn},
 *    agent {id, tool, args, as}, drop {email}, ping, welcome {labId}.
 *  - A lab may reply only to ids the hub sent it and still waits on; anything
 *    else is dropped and logged (the reason, never the frame).
 *  - A call waits 30 s; an agent call waits its tool's timeout + 10 s, or
 *    timeoutMs when the caller gives one.
 *  - Ping every 20 s; two missed pongs, a close, an error or replace() make the
 *    link offline, once: every pending call fails with "Lab <name> went
 *    offline." and every terminal / serial id still open gets an exit event
 *    (exitCode -1), so pages are never left with a dead tab that looks alive.
 */

/**
 * @param {{rpc: {handle: Function, close: Function, dropPerson: Function},
 *          agent: {call: Function, dropPerson: Function}}} deps
 * The caller builds rpc with broadcast: (ch, p) => link.emit(null, ch, p).
 */
function createLocalLink({ rpc, agent }) {
  const handlers = [];
  const conns = new Map(); // connId -> c, one stable object per connection

  function emit(connId, ch, payload) {
    for (const fn of handlers) {
      try { fn(connId, ch, payload); } catch { /* one bad listener must not stop the rest */ }
    }
  }

  function connFor(connId, email) {
    let c = conns.get(connId);
    if (!c) {
      let gone = false;
      const owner = {
        id: connId,
        isDestroyed: () => gone,
        send: (ch, payload) => { if (!gone) emit(connId, ch, payload); },
        destroy: () => { gone = true; },
      };
      c = { id: connId, email, owner };
      conns.set(connId, c);
    }
    return c;
  }

  return {
    emit,
    async call(connId, email, channel, args, as, onOpened) {
      const value = await rpc.handle(connFor(connId, email), channel, args);
      if (onOpened) onOpened(value); // in-process: the PTY's output comes in a later tick
      return value;
    },
    close(connId) {
      const c = conns.get(connId);
      if (!c) return;
      conns.delete(connId);
      c.owner.destroy();
      rpc.close(c);
    },
    agentCall: async (as, tool, args) => agent.call(as.email, tool, args),
    dropPerson(email) { rpc.dropPerson(email); agent.dropPerson(email); },
    onEvent(fn) { handlers.push(fn); },
    online: () => true,
    info: () => ({ agentVersion: null, refused: null }),
  };
}

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const BAD = (what) => ({ ok: false, error: what });

/** Validate one frame a lab sent to the hub. @returns {{ok: boolean, error?: string}} */
function checkLabFrame(f) {
  if (!isObj(f)) return BAD('frame is not an object');
  switch (f.t) {
    case 'reply':
      if (!Number.isInteger(f.id)) return BAD('reply needs an integer id');
      if (typeof f.ok !== 'boolean') return BAD('reply needs a boolean ok');
      if (f.error !== undefined && typeof f.error !== 'string') return BAD('reply error must be a string');
      return { ok: true };
    case 'event':
      if (f.conn !== null && typeof f.conn !== 'string') return BAD('event conn must be a string or null');
      if (typeof f.ch !== 'string') return BAD('event needs a string channel');
      return { ok: true };
    case 'hello':
      if (!Number.isInteger(f.protocol)) return BAD('hello needs an integer protocol');
      if (typeof f.agentVersion !== 'string') return BAD('hello needs a string agentVersion');
      return { ok: true };
    case 'pong':
      return { ok: true };
    default:
      return BAD('frame type not allowed from a lab');
  }
}

const MAX_FRAME = 1024 * 1024; // the wire's limit, both ways
const OPEN = 1; // WebSocket.OPEN
const AGENT_WAIT_MS = 30000;
const AGENT_WAIT_MAX_MS = 120000;
const AGENT_GRACE_MS = 10000;
/** Replies that open something on the lab, and what kind (R4). */
const OPENS = { 'terminal:create': 'terminal', 'serial:connect': 'serial' };

/** How long the hub waits on one agent tool call: the tool's own timeout (max 120 s) + 10 s. */
function agentWaitMs(args) {
  const asked = Number(args && args.timeout_ms);
  const own = Number.isFinite(asked) && asked > 0 ? asked : AGENT_WAIT_MS;
  return Math.min(own, AGENT_WAIT_MAX_MS) + AGENT_GRACE_MS;
}

/** The terminal and serial ids each connection has open on a lab. An id belongs to one conn at a time. */
function createOpenIds() {
  const byConn = new Map(); // connId -> Map<'kind:id', {kind, id}>
  const key = (kind, id) => `${kind}:${id}`;
  return {
    add(conn, kind, id) {
      const valid = (typeof id === 'number' && Number.isFinite(id)) || (typeof id === 'string' && id !== '');
      if (!valid) return;
      for (const m of byConn.values()) m.delete(key(kind, id));
      if (!byConn.has(conn)) byConn.set(conn, new Map());
      byConn.get(conn).set(key(kind, id), { kind, id });
    },
    remove(conn, kind, id) {
      const m = byConn.get(conn);
      if (!m) return;
      m.delete(key(kind, id));
      if (!m.size) byConn.delete(conn);
    },
    forget(conn) { byConn.delete(conn); },
    /** Everything still open, emptied. */
    drain() {
      const all = [...byConn].flatMap(([conn, m]) => [...m.values()].map((o) => ({ conn, ...o })));
      byConn.clear();
      return all;
    },
  };
}

/**
 * A lab reached over its agent's WebSocket (Task 5 makes one after a valid hello).
 * @param {{ws: import('ws'), lab: {id: string, name: string}, log?: Function,
 *          timeoutMs?: number, pingMs?: number, agentVersion?: string|null}} deps
 */
function createRemoteLink({ ws, lab, log = () => {}, timeoutMs = 30000, pingMs = 20000, agentVersion = null }) {
  const handlers = [];
  const pending = new Map(); // id -> {resolve, reject, timer, conn, ch, args}
  const ids = createOpenIds();
  const name = lab.name;
  let nextId = 0;
  let offline = false;
  let awaitingPong = false;
  let misses = 0;

  const emit = (connId, ch, payload) => {
    for (const fn of handlers) {
      try { fn(connId, ch, payload); } catch { /* one bad listener must not stop the rest */ }
    }
  };
  const wentOffline = () => new Error(`Lab ${name} went offline.`);

  function send(frame) {
    const text = JSON.stringify(frame);
    if (Buffer.byteLength(text) > MAX_FRAME) throw new Error(`Too large to send to lab ${name}.`);
    ws.send(text);
  }
  function trySend(frame) {
    try { send(frame); } catch (e) { log(`[labs] ${name}: could not send a ${frame.t} frame: ${e.message}`); }
  }

  function request(frame, waitMs, meta = {}) {
    if (offline) return Promise.reject(wentOffline());
    const id = ++nextId;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(Object.assign(new Error(`Lab ${name} did not answer.`), { timedOut: true }));
      }, waitMs);
      pending.set(id, { resolve, reject, timer, ...meta });
      try { send({ ...frame, id }); } catch (e) {
        clearTimeout(timer);
        pending.delete(id);
        reject(e);
      }
    });
  }

  /** Remember what a successful reply opened (or adopted) for its conn. */
  function noteOpened(p, value) {
    if (!isObj(value)) return;
    if (OPENS[p.ch]) ids.add(p.conn, OPENS[p.ch], value.id);
    else if (p.ch === 'terminal:adopt' && value.success === true && Array.isArray(p.args)) ids.add(p.conn, 'terminal', Number(p.args[0]));
  }

  function onReply(f) {
    const p = pending.get(f.id);
    if (!p) { log(`[labs] ${name}: dropped a reply for a call it was not asked`); return; }
    pending.delete(f.id);
    clearTimeout(p.timer);
    if (!f.ok) { p.reject(new Error(f.error || `Lab ${name} refused the call.`)); return; }
    const value = f.value === undefined ? null : f.value;
    noteOpened(p, value);
    // Before resolving: ws delivers the frames of one socket read in one tick, so the
    // id's first output (or SSH password prompt) may be the very next frame.
    if (p.onOpened) {
      try { p.onOpened(value); } catch (e) { log(`[labs] ${name}: an onOpened hook failed: ${e.message}`); }
    }
    p.resolve(value);
  }

  function onLabEvent(f) {
    if (f.conn !== null && isObj(f.payload)) {
      if (f.ch === 'terminal:exit') ids.remove(f.conn, 'terminal', f.payload.id);
      else if (f.ch === 'serial:exit') ids.remove(f.conn, 'serial', f.payload.id);
    }
    emit(f.conn, f.ch, f.payload);
  }

  function onMessage(raw) {
    if (offline) return;
    let f;
    try { f = JSON.parse(String(raw)); } catch { log(`[labs] ${name}: dropped a frame that is not JSON`); return; }
    const check = checkLabFrame(f);
    if (!check.ok) { log(`[labs] ${name}: dropped a frame (${check.error})`); return; }
    if (f.t === 'reply') onReply(f);
    else if (f.t === 'event') onLabEvent(f);
    else if (f.t === 'pong') { awaitingPong = false; misses = 0; }
    // A second hello carries nothing the hub needs after the handshake: ignored.
  }

  /** Offline, once: fail every pending call, end every open terminal / serial id, then end the socket. */
  function goOffline(why, end = () => {}) {
    if (offline) return;
    offline = true;
    clearInterval(pinger);
    log(`[labs] ${name} offline (${why})`);
    for (const p of pending.values()) { clearTimeout(p.timer); p.reject(wentOffline()); }
    pending.clear();
    for (const { conn, kind, id } of ids.drain()) emit(conn, `${kind}:exit`, { id, exitCode: -1 });
    try { end(); } catch { /* already closed */ }
  }

  const pinger = setInterval(() => {
    if (awaitingPong) misses += 1;
    if (misses >= 2) { goOffline('two missed pongs', () => ws.terminate()); return; }
    awaitingPong = true;
    trySend({ t: 'ping' });
  }, pingMs);

  ws.on('message', onMessage);
  ws.on('close', () => goOffline('socket closed'));
  ws.on('error', (e) => goOffline(`socket error: ${e.message}`, () => ws.terminate()));
  if (ws.readyState !== OPEN) goOffline('socket not open');
  else trySend({ t: 'welcome', labId: lab.id });

  return {
    call: (connId, email, ch, args, as, onOpened) => request(
      { t: 'call', conn: connId, ch, args: Array.isArray(args) ? args : [], as: { ...(as || {}), email } },
      timeoutMs, { conn: connId, ch, args, onOpened },
    ),
    close(connId) {
      ids.forget(connId);
      if (!offline) trySend({ t: 'close', conn: connId });
    },
    agentCall: (as, tool, args, timeoutMs) => request(
      { t: 'agent', tool, args: isObj(args) ? args : {}, as },
      Number.isFinite(timeoutMs) && timeoutMs > 0 ? timeoutMs : agentWaitMs(args),
    ),
    dropPerson(email) { if (!offline) trySend({ t: 'drop', email }); },
    onEvent(fn) { handlers.push(fn); },
    online: () => !offline,
    info: () => ({ agentVersion, refused: null }),
    /** The same lab connected again (Task 5): this link goes offline and its socket is closed. */
    replace() { goOffline('replaced by a new connection', () => ws.close(4000, 'replaced')); },
  };
}

module.exports = { createLocalLink, createRemoteLink, checkLabFrame, agentWaitMs, MAX_FRAME };
