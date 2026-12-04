'use strict';
/**
 * The lab agent (lab-agent.js) against a real in-process hub: a ws
 * WebSocketServer on 127.0.0.1:0 whose sockets are wrapped in createRemoteLink,
 * exactly as the hub will. PTYs are fakes, as in web-rpc.test.js.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { WebSocketServer } = require('ws');
const { createRemoteLink, MAX_FRAME } = require('../../src/web/lab-link');
const { runLabAgent, backoffDelay, labRules, startLabRuntime, PROTOCOL, AGENT_VERSION } = require('../../src/web/lab-agent');
const { createUserStore } = require('../../src/web/user-store');

const unix = { isWindows: () => false, resolveCommand: (c) => c, findShell: () => '/bin/sh', loginShellArgs: () => ['-l'] };
const KEY = 'test-lab-key-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
const LAB = { id: 'abcdefgh', name: 'Bench' };
const PROFILE = { id: 'p1', name: 'NTC', protocol: 'ssh', host: '10.0.0.1', username: 'root', aiEnabled: true };
const until = async (fn, ms = 3000) => {
  const end = Date.now() + ms;
  while (!fn()) {
    if (Date.now() > end) throw new Error('condition not met in time');
    await new Promise((r) => setTimeout(r, 5));
  }
};

function fakePty() {
  const dataCbs = []; const exitCbs = [];
  return {
    pid: 1, written: [], killed: false,
    onData: (cb) => dataCbs.push(cb), onExit: (cb) => exitCbs.push(cb),
    write(d) { this.written.push(d); }, resize() {}, kill() { this.killed = true; },
    emit: (d) => dataCbs.forEach((cb) => cb(d)),
  };
}

/** A hub: every agent socket that says hello gets a remote link (which sends welcome). */
async function startHub({ welcome = true, linkOpts = {} } = {}) {
  const wss = new WebSocketServer({ host: '127.0.0.1', port: 0, maxPayload: MAX_FRAME });
  await new Promise((r) => wss.once('listening', r));
  const labs = []; // {ws, req, hello, link, at}
  wss.on('connection', (ws, req) => {
    const entry = { ws, req, at: Date.now(), hello: null, link: null };
    labs.push(entry);
    ws.once('message', (raw) => {
      entry.hello = JSON.parse(String(raw));
      if (welcome) entry.link = createRemoteLink({ ws, lab: LAB, timeoutMs: 3000, ...linkOpts });
    });
  });
  return { wss, labs, url: `ws://127.0.0.1:${wss.address().port}` };
}

let base; let spawned; let hub; let agent; let logs;
function start(env = {}, extra = {}) {
  agent = runLabAgent({
    hubUrl: hub.url, key: KEY, dataDir: base, env: { HOME: '/', PATH: '/bin', ...env },
    spawn: (file, args, opts) => {
      const p = fakePty();
      spawned.push({ file, args, opts, pty: p });
      setImmediate(() => p.emit('lab:~$ '));
      return p;
    },
    SerialPort: null, platform: unix, log: (m) => logs.push(m), ...extra,
  });
  return agent;
}
async function linked(i = 0) {
  await until(() => hub.labs[i] && hub.labs[i].link);
  return hub.labs[i].link;
}

beforeEach(async () => {
  base = fs.mkdtempSync(path.join(os.tmpdir(), 'web-lab-agent-'));
  createUserStore(base, { sharedProfiles: true }).saveProfiles('alice@x.com', [PROFILE]);
  spawned = []; logs = []; agent = null;
  hub = await startHub();
});
afterEach(async () => {
  if (agent) await agent.stop();
  for (const l of hub.labs) l.ws.terminate();
  await new Promise((r) => hub.wss.close(r));
  fs.rmSync(base, { recursive: true, force: true });
});

const ALICE = { email: 'alice@x.com', admin: false, localShell: true };
const BOB = { email: 'bob@x.com', admin: false, localShell: true };

test('round trip: hub call → lab rpc → reply; lab event → onEvent', async () => {
  start({ LAB_LOCAL_SHELL: 'on', LAB_KEY: 'SHOULD-NOT-LEAK' });
  const link = await linked();
  // What the agent sent the hub: the key as a Bearer header, then hello.
  expect(hub.labs[0].req.headers.authorization).toBe(`Bearer ${KEY}`);
  expect(hub.labs[0].req.url).toBe('/agent');
  expect(hub.labs[0].hello).toEqual({ t: 'hello', protocol: PROTOCOL, agentVersion: AGENT_VERSION });
  expect(AGENT_VERSION).toBe(require('../../src/web/package.json').version);

  const seen = [];
  link.onEvent((conn, ch, p) => seen.push([conn, ch, p]));
  const r = await link.call('ws-1', 'alice@x.com', 'terminal:create', [{}], ALICE);
  expect(r).toEqual({ id: 1, debugCmd: null, authPending: false });
  expect(spawned).toHaveLength(1);
  expect(spawned[0].opts.env.LAB_KEY).toBeUndefined(); // the key never reaches a child
  await until(() => seen.some(([, ch]) => ch === 'terminal:data'));
  expect(seen).toContainEqual(['ws-1', 'terminal:data', { id: 1, data: 'lab:~$ ' }]);

  // A broadcast from the lab's rpc arrives with a null conn.
  expect(await link.call('ws-1', 'alice@x.com', 'profiles:save', [[PROFILE]], ALICE)).toBe(true);
  await until(() => seen.some(([, ch]) => ch === 'profiles:changed'));
  expect(seen).toContainEqual([null, 'profiles:changed', {}]);

  // Errors come back as rejections with the lab's message.
  await expect(link.call('ws-1', 'alice@x.com', 'terminal:create', [{ profileId: 'nope' }], ALICE))
    .rejects.toThrow(/No saved profile/);

  // MCP: the agent is built on welcome with idPrefix = labId + ':' (R2).
  const opened = await link.agentCall(ALICE, 'connect', { protocol: 'local' });
  expect(opened).toMatch(/ID: abcdefgh:2/);
  expect(await link.agentCall(ALICE, 'list_sessions', {})).toMatch(/"id": "abcdefgh:2"/);
  expect(logs.join('\n')).not.toMatch(new RegExp(KEY));
});

test('as.admin feeds reservations: a non-admin cannot release someone else', async () => {
  start();
  const link = await linked();
  expect(await link.call('ws-a', 'alice@x.com', 'reservations:reserve', ['p1', 30], ALICE)).toBe(true);
  await expect(link.call('ws-b', 'bob@x.com', 'reservations:release', ['p1'], BOB))
    .rejects.toThrow(/Only alice@x.com \(or an admin\)/);
  const list = await link.call('ws-b', 'bob@x.com', 'reservations:list', [], BOB);
  expect(list.admin).toBe(false);
  expect(list.items.p1.holder).toBe('alice@x.com');
  // The hub now says Bob is an admin of this lab: the same call succeeds.
  const bobAdmin = { ...BOB, admin: true };
  expect((await link.call('ws-b', 'bob@x.com', 'reservations:list', [], bobAdmin)).admin).toBe(true);
  expect(await link.call('ws-b', 'bob@x.com', 'reservations:release', ['p1'], bobAdmin)).toBe(true);
});

test('LAB_LOCAL_SHELL unset: local terminal refused even if as.localShell is true', async () => {
  start();
  const link = await linked();
  await expect(link.call('ws-1', 'alice@x.com', 'terminal:create', [{}], ALICE)).rejects.toThrow(/Local terminals are turned off/);
  await expect(link.agentCall(ALICE, 'connect', { protocol: 'local' })).rejects.toThrow(/Local terminals are turned off/);
  expect(spawned).toHaveLength(0);
});

test('LAB_LOCAL_SHELL=on: as.localShell false still refuses; true allows', async () => {
  start({ LAB_LOCAL_SHELL: 'on' });
  const link = await linked();
  await expect(link.call('ws-1', 'alice@x.com', 'terminal:create', [{}], { ...ALICE, localShell: false }))
    .rejects.toThrow(/Local terminals are turned off/);
  expect(spawned).toHaveLength(0);
  expect((await link.call('ws-1', 'alice@x.com', 'terminal:create', [{}], ALICE)).id).toBe(1);
});

test('labRules: isAdmin and localShell read the as cache, case-insensitively', () => {
  const asCache = new Map([['alice@x.com', { admin: true, localShell: true }], ['bob@x.com', { admin: false, localShell: false }]]);
  const on = labRules({ asCache, env: { LAB_LOCAL_SHELL: 'on' } });
  expect(on.isAdmin('Alice@X.com')).toBe(true);
  expect(on.isAdmin('bob@x.com')).toBe(false);
  expect(on.isAdmin('nobody@x.com')).toBe(false);
  expect(on.localShell('alice@x.com')).toBe(true);
  expect(on.localShell('bob@x.com')).toBe(false);
  expect(labRules({ asCache, env: { LAB_LOCAL_SHELL: 'yes' } }).localShell('alice@x.com')).toBe(false);
});

test('a dropped hub connection ends the lab terminals and agent sessions opened through it', async () => {
  start({ LAB_LOCAL_SHELL: 'on' }, { retry: { firstMs: 60000, random: () => 0.5 } });
  const link = await linked();
  await link.call('ws-1', 'alice@x.com', 'terminal:create', [{}], ALICE);
  await link.agentCall(ALICE, 'connect', { protocol: 'local' });
  expect(spawned.map((s) => s.pty.killed)).toEqual([false, false]);
  hub.labs[0].ws.terminate();
  await until(() => spawned.every((s) => s.pty.killed));
  await until(() => logs.includes('[lab] reconnecting in 60.0 s'));
});

test('close and drop frames reach rpc.close / rpc.dropPerson', async () => {
  start({ LAB_LOCAL_SHELL: 'on' });
  const link = await linked();
  await link.call('ws-1', 'alice@x.com', 'terminal:create', [{}], ALICE);
  await link.call('ws-2', 'alice@x.com', 'terminal:create', [{}], ALICE);
  link.close('ws-1');
  await until(() => spawned[0].pty.killed);
  expect(spawned[1].pty.killed).toBe(false);
  link.dropPerson('alice@x.com');
  await until(() => spawned[1].pty.killed);
});

const reconnectLogs = () => logs.filter((l) => l.startsWith('[lab] reconnecting in '));

test('runLabAgent reconnects with backoff after the hub closes', async () => {
  await new Promise((r) => hub.wss.close(r));
  hub = await startHub({ welcome: false }); // no welcome: the delay keeps doubling
  hub.wss.on('connection', (ws) => setTimeout(() => ws.close(), 5));
  start({}, { retry: { firstMs: 100, random: () => 0.5 } });
  await until(() => hub.labs.length >= 4, 5000);
  // The delays the agent chose (deterministic random), not wall-clock gaps.
  expect(reconnectLogs().slice(0, 3)).toEqual(['[lab] reconnecting in 0.1 s', '[lab] reconnecting in 0.2 s', '[lab] reconnecting in 0.4 s']);
  // And it did wait at least that long before each new connection.
  [100, 200, 400].forEach((want, i) => expect(hub.labs[i + 1].at - hub.labs[i].at).toBeGreaterThanOrEqual(want - 5));
  expect(hub.labs.every((l) => l.req.headers.authorization === `Bearer ${KEY}`)).toBe(true);
});

test('a welcome resets the backoff to the first delay', async () => {
  start({}, { retry: { firstMs: 100, random: () => 0.5 } });
  for (let i = 0; i < 3; i += 1) {
    await linked(i);
    hub.labs[i].ws.close();
    await until(() => hub.labs[i + 1]);
  }
  // Welcomed each time, so every retry waits the first delay again (never 0.2 s, 0.4 s).
  expect(reconnectLogs()).toEqual(Array(3).fill('[lab] reconnecting in 0.1 s'));
});

test('watchdog: a hub that goes silent after welcome is dropped and the lab reconnects', async () => {
  await new Promise((r) => hub.wss.close(r));
  hub = await startHub({ linkOpts: { pingMs: 1e9 } }); // welcome, then nothing at all
  start({}, { watchdogMs: 200, retry: { firstMs: 20, random: () => 0.5 } });
  await linked(0);
  const closed = new Promise((r) => hub.labs[0].ws.once('close', r));
  await closed; // the lab terminated a socket the hub never closed
  await linked(1);
  expect(logs).toContain('[lab] nothing from the hub in 0.2 s; dropping the connection');
});

test('a malformed HUB_URL logs and keeps retrying with backoff, never throwing or logging the key', async () => {
  start({}, { hubUrl: `not a url ${KEY}`, retry: { firstMs: 10, random: () => 0.5 } });
  await until(() => logs.filter((l) => l.startsWith('[lab] cannot connect')).length >= 3);
  expect(reconnectLogs().slice(0, 2)).toEqual(['[lab] reconnecting in 0.0 s', '[lab] reconnecting in 0.0 s']);
  expect(logs.join('\n')).not.toContain(KEY);
  expect(logs.join('\n')).toContain('<key>');
});

test('drop frame: rpc and agent drop the person, their reservations are released, and their as is forgotten', async () => {
  start({ LAB_LOCAL_SHELL: 'on' });
  const link = await linked();
  await link.call('ws-1', 'alice@x.com', 'terminal:create', [{}], ALICE);
  expect(await link.call('ws-1', 'alice@x.com', 'reservations:reserve', ['p1', 30], ALICE)).toBe(true);
  expect((await link.call('ws-2', 'bob@x.com', 'reservations:list', [], BOB)).items.p1.holder).toBe('alice@x.com');
  link.dropPerson('Alice@x.com');
  await until(() => spawned[0].pty.killed);
  // Bob's call carries only his own as, so the list shows what the lab now holds.
  const after = await link.call('ws-2', 'bob@x.com', 'reservations:list', [], BOB);
  expect(after.items.p1).toBeUndefined();
  const held = JSON.parse(fs.readFileSync(path.join(base, 'shared', 'reservations.json'), 'utf8'));
  expect(held.p1).toBeUndefined();
});

test('backoffDelay: 1 s doubling to 60 s, ±20% jitter', () => {
  const mid = { random: () => 0.5 };
  expect([0, 1, 2, 3, 5, 6, 7, 50].map((n) => backoffDelay(n, mid))).toEqual([1000, 2000, 4000, 8000, 32000, 60000, 60000, 60000]);
  expect(backoffDelay(0, { random: () => 0 })).toBe(800);
  expect(backoffDelay(0, { random: () => 1 })).toBe(1200);
  expect(backoffDelay(99, { random: () => 1 })).toBe(72000);
});

describe('startLabRuntime on its own', () => {
  function fakeWs() {
    const on = {}; const sent = [];
    return {
      sent, readyState: 1,
      on: (ev, fn) => { (on[ev] = on[ev] || []).push(fn); },
      send: (t) => sent.push(t),
      terminate() { this.terminated = true; this.fire('close'); },
      fire: (ev, arg) => (on[ev] || []).forEach((fn) => fn(arg)),
      frame(f) { this.fire('message', Buffer.from(JSON.stringify(f))); },
      frames: () => sent.map((t) => JSON.parse(t)),
    };
  }
  const tick = () => new Promise((r) => setImmediate(r));

  test('a frame from the hub keeps the watchdog quiet; silence for watchdogMs drops the socket (fake timers)', () => {
    jest.useFakeTimers();
    try {
      const ws = fakeWs(); const log = jest.fn();
      const rpc = { handle: jest.fn(), close: jest.fn(), dropPerson: jest.fn() };
      startLabRuntime({ ws, rpc, makeAgent: () => null, asCache: new Map(), log, watchdogMs: 200 });
      for (let i = 0; i < 10; i += 1) { // 1.5 s of pings, each well inside the watchdog
        jest.advanceTimersByTime(150);
        ws.frame({ t: 'ping' });
      }
      expect(ws.terminated).toBeUndefined();
      expect(log).not.toHaveBeenCalled();
      jest.advanceTimersByTime(199);
      expect(ws.terminated).toBeUndefined();
      jest.advanceTimersByTime(1);
      expect(ws.terminated).toBe(true);
      expect(log).toHaveBeenCalledWith('[lab] nothing from the hub in 0.2 s; dropping the connection');
    } finally {
      jest.useRealTimers();
    }
  });

  test('agent frames before welcome get an error reply; ping → pong; junk is dropped and logged', async () => {
    const ws = fakeWs(); const log = jest.fn();
    const rpc = { handle: jest.fn(async () => undefined), close: jest.fn(), dropPerson: jest.fn() };
    const agent = { call: jest.fn(async () => 'ok'), dropPerson: jest.fn(), closeAll: jest.fn() };
    const makeAgent = jest.fn(() => agent);
    startLabRuntime({ ws, rpc, makeAgent, asCache: new Map(), log });
    ws.frame({ t: 'agent', id: 1, tool: 'roll_call', args: {}, as: ALICE });
    ws.frame({ t: 'ping' });
    ws.fire('message', Buffer.from('not json SECRET'));
    ws.frame({ t: 'reply', id: 9, ok: true });
    ws.frame({ t: 'call', conn: 'ws-1', ch: 'x', as: ALICE }); // no id
    await tick();
    expect(ws.frames()).toEqual([
      { t: 'reply', id: 1, ok: false, error: 'This lab has not been welcomed by the hub yet.' },
      { t: 'pong' },
    ]);
    expect(log.mock.calls.map((c) => c[0]).join('\n')).not.toMatch(/SECRET/);
    expect(log).toHaveBeenCalledTimes(3);

    ws.frame({ t: 'welcome', labId: 'abcdefgh' });
    ws.frame({ t: 'welcome', labId: 'zzzzzzzz' }); // only the first welcome builds an agent
    ws.frame({ t: 'agent', id: 2, tool: 'roll_call', args: {}, as: ALICE });
    ws.frame({ t: 'call', id: 3, conn: 'ws-1', ch: 'renderer:ready', args: [], as: ALICE });
    await tick();
    expect(makeAgent).toHaveBeenCalledTimes(1);
    expect(makeAgent).toHaveBeenCalledWith('abcdefgh');
    expect(agent.call).toHaveBeenCalledWith('alice@x.com', 'roll_call', {});
    // An undefined value is sent as null, and a success reply has no error field.
    expect(ws.frames().slice(2)).toEqual([
      { t: 'reply', id: 2, ok: true, value: 'ok' },
      { t: 'reply', id: 3, ok: true, value: null },
    ]);

    ws.fire('close');
    expect(rpc.close).toHaveBeenCalledTimes(1);
    expect(rpc.close.mock.calls[0][0].id).toBe('ws-1');
    expect(agent.closeAll).toHaveBeenCalledTimes(1);
  });

  test('over 1 MiB: an event is dropped and logged, a reply becomes an error', async () => {
    const ws = fakeWs(); const log = jest.fn();
    const big = 'x'.repeat(MAX_FRAME + 10);
    let c = null;
    const rpc = { handle: jest.fn(async (conn) => { c = conn; return big; }), close: jest.fn(), dropPerson: jest.fn() };
    const rt = startLabRuntime({ ws, rpc, makeAgent: () => null, asCache: new Map(), log });
    ws.frame({ t: 'call', id: 1, conn: 'ws-1', ch: 'x', args: [], as: ALICE });
    await tick();
    c.owner.send('terminal:data', { id: 1, data: big });
    rt.broadcast('profiles:changed', { big });
    expect(ws.frames()).toEqual([{ t: 'reply', id: 1, ok: false, error: 'The answer was too large to send to the hub.' }]);
    expect(log.mock.calls.filter(([m]) => /oversize/.test(m))).toHaveLength(3);
    ws.fire('close');
  });

  test('a frame whose as omits localShell keeps the cached value; one that sets it updates it', () => {
    const ws = fakeWs(); const asCache = new Map();
    const rpc = { handle: jest.fn(async () => true), close: jest.fn(), dropPerson: jest.fn() };
    const agent = { call: jest.fn(), dropPerson: jest.fn(), closeAll: jest.fn() };
    startLabRuntime({ ws, rpc, makeAgent: () => agent, asCache, log: jest.fn() });
    ws.frame({ t: 'welcome', labId: 'abcdefgh' });
    ws.frame({ t: 'call', id: 1, conn: 'ws-1', ch: 'x', args: [], as: { ...ALICE, localShell: false } });
    expect(asCache.get('alice@x.com').localShell).toBe(false);
    ws.frame({ t: 'call', id: 2, conn: 'ws-1', ch: 'x', args: [], as: { email: 'alice@x.com', admin: false } });
    expect(asCache.get('alice@x.com').localShell).toBe(false);
    ws.frame({ t: 'call', id: 3, conn: 'ws-1', ch: 'x', args: [], as: { ...ALICE, localShell: true } });
    expect(asCache.get('alice@x.com').localShell).toBe(true);
    ws.frame({ t: 'call', id: 4, conn: 'ws-1', ch: 'x', args: [], as: { email: 'new@x.com', admin: false } });
    expect(asCache.get('new@x.com').localShell).toBe(true);
  });

  test('drop: forgets the as entry, releases reservations, and a throwing step does not stop the rest', async () => {
    const ws = fakeWs(); const log = jest.fn();
    const asCache = new Map();
    const rpc = { handle: jest.fn(async () => true), close: jest.fn(), dropPerson: jest.fn(() => { throw new Error('boom'); }) };
    const agent = { call: jest.fn(), dropPerson: jest.fn(), closeAll: jest.fn() };
    const reservations = { releaseHolder: jest.fn() };
    startLabRuntime({ ws, rpc, makeAgent: () => agent, reservations, asCache, log });
    ws.frame({ t: 'welcome', labId: 'abcdefgh' });
    ws.frame({ t: 'call', id: 1, conn: 'ws-1', ch: 'x', args: [], as: { ...ALICE, admin: true } });
    expect(asCache.get('alice@x.com')).toEqual({ admin: true, localShell: true });
    ws.frame({ t: 'drop', email: 'Alice@X.com' });
    expect(asCache.has('alice@x.com')).toBe(false);
    expect(rpc.dropPerson).toHaveBeenCalledWith('Alice@X.com');
    expect(agent.dropPerson).toHaveBeenCalledWith('Alice@X.com');
    expect(reservations.releaseHolder).toHaveBeenCalledWith('Alice@X.com');
    expect(log).toHaveBeenCalledWith('[lab] dropping a person failed: boom');
    ws.fire('close');
  });

  test('a makeAgent that throws is logged; agent frames still get an error reply', async () => {
    const ws = fakeWs(); const log = jest.fn();
    const rpc = { handle: jest.fn(), close: jest.fn(), dropPerson: jest.fn() };
    startLabRuntime({ ws, rpc, makeAgent: () => { throw new Error('no agent'); }, asCache: new Map(), log });
    expect(() => ws.frame({ t: 'welcome', labId: 'abcdefgh' })).not.toThrow();
    expect(log).toHaveBeenCalledWith('[lab] could not start the MCP agent: no agent');
    ws.frame({ t: 'agent', id: 1, tool: 'roll_call', args: {}, as: ALICE });
    await tick();
    expect(ws.frames()).toEqual([{ t: 'reply', id: 1, ok: false, error: 'This lab has not been welcomed by the hub yet.' }]);
    ws.fire('close');
  });

  test('the watchdog terminates a silent socket; every frame resets it; close clears it (fake timers)', () => {
    jest.useFakeTimers();
    try {
      const ws = fakeWs(); const log = jest.fn();
      startLabRuntime({ ws, rpc: { close: jest.fn() }, makeAgent: () => null, asCache: new Map(), log, watchdogMs: 50000 });
      jest.advanceTimersByTime(49999);
      ws.frame({ t: 'ping' }); // any frame resets it
      jest.advanceTimersByTime(49999);
      expect(ws.terminated).toBeUndefined();
      jest.advanceTimersByTime(1);
      expect(ws.terminated).toBe(true);
      expect(log).toHaveBeenCalledWith('[lab] nothing from the hub in 50.0 s; dropping the connection');
      const ws2 = fakeWs();
      startLabRuntime({ ws: ws2, rpc: { close: jest.fn() }, makeAgent: () => null, asCache: new Map(), log });
      ws2.fire('close');
      jest.advanceTimersByTime(1e6);
      expect(ws2.terminated).toBeUndefined();
    } finally { jest.useRealTimers(); }
  });

  test('a call frame with no as.email, or a non-string conn or ch, gets "Malformed call." and never reaches rpc.handle', async () => {
    const ws = fakeWs(); const log = jest.fn(); const asCache = new Map();
    const rpc = { handle: jest.fn(async () => 'should not run'), close: jest.fn(), dropPerson: jest.fn() };
    startLabRuntime({ ws, rpc, makeAgent: () => null, asCache, log });
    const bad = [
      { t: 'call', id: 1, conn: 'ws-1', ch: 'profiles:load', args: [] },                                  // no as
      { t: 'call', id: 2, conn: 'ws-1', ch: 'profiles:load', args: [], as: { admin: true } },             // as without email
      { t: 'call', id: 3, conn: 'ws-1', ch: 'profiles:load', args: [], as: { email: '' } },               // empty email
      { t: 'call', id: 4, conn: 'ws-1', ch: 'profiles:load', args: [], as: { email: 42 } },               // email not a string
      { t: 'call', id: 5, conn: 'ws-1', ch: 'profiles:load', args: [], as: 'alice@x.com' },               // as not an object
      { t: 'call', id: 6, conn: 7, ch: 'profiles:load', args: [], as: ALICE },                            // conn a number
      { t: 'call', id: 7, conn: { id: 'ws-1' }, ch: 'profiles:load', args: [], as: ALICE },               // conn an object
      { t: 'call', id: 8, ch: 'profiles:load', args: [], as: ALICE },                                     // no conn
      { t: 'call', id: 9, conn: 'ws-1', ch: ['profiles:load'], args: [], as: ALICE },                     // ch not a string
    ];
    for (const f of bad) ws.frame(f);
    await tick();
    expect(rpc.handle).not.toHaveBeenCalled();
    expect(ws.frames()).toEqual(bad.map((f) => ({ t: 'reply', id: f.id, ok: false, error: 'Malformed call.' })));
    // No connection was made for any of them, so closing the socket closes nothing.
    ws.fire('close');
    expect(rpc.close).not.toHaveBeenCalled();
    // A well-formed call afterwards still goes through.
    const ws2 = fakeWs();
    startLabRuntime({ ws: ws2, rpc, makeAgent: () => null, asCache, log });
    ws2.frame({ t: 'call', id: 10, conn: 'ws-1', ch: 'profiles:load', args: [], as: ALICE });
    await tick();
    expect(rpc.handle).toHaveBeenCalledTimes(1);
    expect(rpc.handle.mock.calls[0][0]).toMatchObject({ id: 'ws-1', email: 'alice@x.com' });
    ws2.fire('close');
  });

  test('an agent frame before welcome is refused without building or calling an agent; a malformed one after welcome is refused too', async () => {
    const ws = fakeWs(); const log = jest.fn();
    const rpc = { handle: jest.fn(), close: jest.fn(), dropPerson: jest.fn() };
    const agent = { call: jest.fn(async () => 'ran'), dropPerson: jest.fn(), closeAll: jest.fn() };
    const makeAgent = jest.fn(() => agent);
    startLabRuntime({ ws, rpc, makeAgent, asCache: new Map(), log });
    ws.frame({ t: 'agent', id: 1, tool: 'connect', args: { profileName: 'NTC' }, as: ALICE });
    ws.frame({ t: 'agent', id: 2, tool: 'list_profiles', args: {}, as: { ...ALICE, admin: true } });
    await tick();
    expect(makeAgent).not.toHaveBeenCalled();
    expect(agent.call).not.toHaveBeenCalled();
    expect(rpc.handle).not.toHaveBeenCalled();
    expect(ws.frames()).toEqual([1, 2].map((id) => ({ t: 'reply', id, ok: false, error: 'This lab has not been welcomed by the hub yet.' })));

    ws.frame({ t: 'welcome', labId: 'abcdefgh' });
    ws.frame({ t: 'agent', id: 3, tool: 'list_profiles', args: {} });                 // no as
    ws.frame({ t: 'agent', id: 4, tool: 42, args: {}, as: ALICE });                   // tool not a string
    ws.frame({ t: 'agent', id: 5, tool: 'list_profiles', args: 'x', as: ALICE });     // args not an object: becomes {}
    await tick();
    expect(ws.frames().slice(2)).toEqual([
      { t: 'reply', id: 3, ok: false, error: 'Malformed agent call.' },
      { t: 'reply', id: 4, ok: false, error: 'Malformed agent call.' },
      { t: 'reply', id: 5, ok: true, value: 'ran' },
    ]);
    expect(agent.call).toHaveBeenCalledTimes(1);
    expect(agent.call).toHaveBeenCalledWith('alice@x.com', 'list_profiles', {});
    ws.fire('close');
  });
});

test('lab-agent.js as main exits 2 with a clear message when LAB_KEY is missing', () => {
  const env = { ...process.env };
  delete env.LAB_KEY;
  const r = spawnSync(process.execPath, [path.join(__dirname, '../../src/web/lab-agent.js')], { env, encoding: 'utf8', timeout: 10000 });
  expect(r.status).toBe(2);
  expect(r.stderr).toMatch(/LAB_KEY must be set/);
});
