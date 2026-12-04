'use strict';
/** LabLink: the in-process local link and the guard for frames a lab sends. */
const { WebSocket, WebSocketServer } = require('ws');
const { createLocalLink, createRemoteLink, checkLabFrame, agentWaitMs, MAX_FRAME } = require('../../src/web/lab-link');

function fakes() {
  const calls = [];
  const rpc = {
    handle: jest.fn(async (c, ch, args) => { calls.push(c); return { ch, args, email: c.email }; }),
    close: jest.fn(),
    dropPerson: jest.fn(),
  };
  const agent = { call: jest.fn(async (email, name, args) => `${email}:${name}:${JSON.stringify(args)}`), dropPerson: jest.fn() };
  return { rpc, agent, calls };
}

describe('createLocalLink', () => {
  test('calls reach rpc with a stable per-conn c; events come back tagged', async () => {
    const { rpc, agent, calls } = fakes();
    const link = createLocalLink({ rpc, agent });
    const seen = [];
    link.onEvent((conn, ch, p) => seen.push([conn, ch, p]));

    expect(await link.call('ws-1', 'a@x.com', 'profiles:list', [1], { email: 'a@x.com' }))
      .toEqual({ ch: 'profiles:list', args: [1], email: 'a@x.com' });
    await link.call('ws-1', 'a@x.com', 'other', []);
    await link.call('ws-2', 'b@x.com', 'other', []);
    expect(calls[0]).toBe(calls[1]);
    expect(calls[2]).not.toBe(calls[0]);
    expect(calls[0].id).toBe('ws-1');
    expect(calls[0].owner.id).toBe('ws-1');
    expect(calls[0].owner.isDestroyed()).toBe(false);

    calls[0].owner.send('terminal:data', { id: 1 });
    expect(seen).toEqual([['ws-1', 'terminal:data', { id: 1 }]]);
  });

  test('emit fans out to every handler, with a null conn for broadcasts', () => {
    const link = createLocalLink(fakes());
    const a = jest.fn(); const b = jest.fn();
    link.onEvent(a); link.onEvent(b);
    link.emit(null, 'reservations:changed', { x: 1 });
    expect(a).toHaveBeenCalledWith(null, 'reservations:changed', { x: 1 });
    expect(b).toHaveBeenCalledWith(null, 'reservations:changed', { x: 1 });
  });

  test('close(connId) calls rpc.close with the same c, destroys the owner, and forgets it', async () => {
    const { rpc, agent, calls } = fakes();
    const link = createLocalLink({ rpc, agent });
    await link.call('ws-1', 'a@x.com', 'x', []);
    const c = calls[0];
    link.close('ws-1');
    expect(rpc.close).toHaveBeenCalledTimes(1);
    expect(rpc.close.mock.calls[0][0]).toBe(c);
    expect(c.owner.isDestroyed()).toBe(true);
    await link.call('ws-1', 'a@x.com', 'x', []);
    expect(calls[1]).not.toBe(c);
    link.close('never-seen');
    expect(rpc.close).toHaveBeenCalledTimes(1);
  });

  test('agentCall, dropPerson, online and info', async () => {
    const { rpc, agent } = fakes();
    const link = createLocalLink({ rpc, agent });
    expect(await link.agentCall({ email: 'a@x.com', admin: true, localShell: true }, 'list_profiles', { q: 1 }))
      .toBe('a@x.com:list_profiles:{"q":1}');
    link.dropPerson('a@x.com');
    expect(rpc.dropPerson).toHaveBeenCalledWith('a@x.com');
    expect(agent.dropPerson).toHaveBeenCalledWith('a@x.com');
    expect(link.online()).toBe(true);
    expect(link.info()).toEqual({ agentVersion: null, refused: null });
  });

  test('a throwing event handler does not stop the others or the caller', () => {
    const link = createLocalLink(fakes());
    const b = jest.fn();
    link.onEvent(() => { throw new Error('boom'); });
    link.onEvent(b);
    expect(() => link.emit('ws-1', 'c', 1)).not.toThrow();
    expect(b).toHaveBeenCalled();
  });
});

describe('checkLabFrame', () => {
  const ok = (f) => expect(checkLabFrame(f)).toEqual({ ok: true });
  const bad = (f) => { const r = checkLabFrame(f); expect(r.ok).toBe(false); expect(typeof r.error).toBe('string'); return r; };

  test('accepts well-formed lab frames', () => {
    ok({ t: 'reply', id: 1, ok: true, value: null });
    ok({ t: 'reply', id: 2, ok: true });
    ok({ t: 'reply', id: 3, ok: false, error: 'nope' });
    ok({ t: 'event', conn: 'ws-1', ch: 'terminal:data', payload: { id: 1 } });
    ok({ t: 'event', conn: null, ch: 'x' });
    ok({ t: 'hello', protocol: 1, agentVersion: '1.0.0' });
    ok({ t: 'pong' });
  });

  test('rejects frames a lab may not send, unknown types and non-objects', () => {
    bad({ t: 'call' });
    bad({ t: 'welcome', labId: 'abc' });
    bad({ t: 'nope' });
    bad({});
    for (const f of [null, undefined, 5, 'str', [], [{ t: 'pong' }]]) bad(f);
  });

  test('rejects wrong field types', () => {
    bad({ t: 'event', conn: 5, ch: 'x' });
    bad({ t: 'event', conn: 'ws-1', ch: 7 });
    bad({ t: 'event', conn: 'ws-1' });
    bad({ t: 'reply', id: '1', ok: true });
    bad({ t: 'reply', id: 1.5, ok: true });
    bad({ t: 'reply', id: 1, ok: 'yes' });
    bad({ t: 'reply', id: 1, ok: false, error: { m: 1 } });
    bad({ t: 'hello', protocol: '1', agentVersion: 'x' });
    bad({ t: 'hello', protocol: 1, agentVersion: 2 });
  });

  test('error messages do not echo frame contents', () => {
    const r = bad({ t: 'SECRET-TOKEN-123' });
    expect(r.error).not.toMatch(/SECRET-TOKEN-123/);
    const r2 = bad({ t: 'event', conn: 'SECRET-TOKEN-123', ch: 9 });
    expect(r2.error).not.toMatch(/SECRET-TOKEN-123/);
  });
});

describe('createRemoteLink over a real socket', () => {
  const LAB = { id: 'abcdefgh', name: 'Bench' };
  const AS = { email: 'a@x.com', admin: false, localShell: true };
  let wss; let lab; let link; let log;

  /** The hub's end is a remote link; the test drives the lab's end by hand. */
  beforeEach(async () => {
    log = jest.fn();
    wss = new WebSocketServer({ host: '127.0.0.1', port: 0, maxPayload: MAX_FRAME });
    await new Promise((r) => wss.once('listening', r));
    const linked = new Promise((r) => wss.once('connection', (ws) => r(createRemoteLink({ ws, lab: LAB, log }))));
    lab = new WebSocket(`ws://127.0.0.1:${wss.address().port}/agent`, { maxPayload: MAX_FRAME });
    lab.frames = [];
    lab.waiters = [];
    lab.on('message', (raw) => {
      const f = JSON.parse(String(raw));
      lab.frames.push(f);
      lab.waiters.filter((w) => w.match(f)).forEach((w) => { lab.waiters.splice(lab.waiters.indexOf(w), 1); w.resolve(f); });
    });
    lab.next = (match) => {
      const had = lab.frames.find(match);
      return had ? Promise.resolve(had) : new Promise((resolve) => lab.waiters.push({ match, resolve }));
    };
    lab.answer = (f) => lab.send(JSON.stringify(f));
    link = await linked;
    await new Promise((r) => (lab.readyState === WebSocket.OPEN ? r() : lab.once('open', r)));
  });
  afterEach(async () => {
    lab.terminate();
    await new Promise((r) => wss.close(r));
  });

  const callFrame = (ch) => lab.next((f) => f.t === 'call' && f.ch === ch);

  test('sends welcome, forwards calls with as.email set, and resolves on the reply', async () => {
    expect(await lab.next((f) => f.t === 'welcome')).toEqual({ t: 'welcome', labId: 'abcdefgh' });
    const p = link.call('ws-1', 'a@x.com', 'profiles:load', [1], { admin: true, localShell: false, email: 'spoof@x.com' });
    const f = await callFrame('profiles:load');
    expect(f).toEqual({ t: 'call', id: f.id, conn: 'ws-1', ch: 'profiles:load', args: [1], as: { admin: true, localShell: false, email: 'a@x.com' } });
    lab.answer({ t: 'reply', id: f.id, ok: true, value: [{ id: 'p1' }] });
    expect(await p).toEqual([{ id: 'p1' }]);

    const q = link.call('ws-1', 'a@x.com', 'x', [], AS);
    const g = await callFrame('x');
    lab.answer({ t: 'reply', id: g.id, ok: false, error: 'No saved profile with that id.' });
    await expect(q).rejects.toThrow('No saved profile with that id.');

    const ag = link.agentCall(AS, 'roll_call', {});
    const a = await lab.next((h) => h.t === 'agent');
    expect(a).toEqual({ t: 'agent', id: a.id, tool: 'roll_call', args: {}, as: AS });
    lab.answer({ t: 'reply', id: a.id, ok: true });
    expect(await ag).toBeNull();

    link.close('ws-1');
    link.dropPerson('b@x.com');
    expect(await lab.next((h) => h.t === 'close')).toEqual({ t: 'close', conn: 'ws-1' });
    expect(await lab.next((h) => h.t === 'drop')).toEqual({ t: 'drop', email: 'b@x.com' });
    expect(link.online()).toBe(true);
    expect(link.info()).toEqual({ agentVersion: null, refused: null });
  });

  test('lab drops mid-call: pending call rejects with "went offline" within 1s, terminal:exit emitted', async () => {
    const seen = [];
    link.onEvent((conn, ch, p) => seen.push([conn, ch, p]));
    // ws-1 opens terminal 7 and serial-2; ws-2 opens terminal 8, which the lab then reports ended.
    const opens = [['ws-1', 'terminal:create', { id: 7 }], ['ws-1', 'serial:connect', { id: 'serial-2' }], ['ws-2', 'terminal:create', { id: 8 }]];
    for (const [conn, ch, value] of opens) {
      const p = link.call(conn, 'a@x.com', ch, [{}], AS);
      const f = await callFrame(ch);
      lab.frames.splice(lab.frames.indexOf(f), 1);
      lab.answer({ t: 'reply', id: f.id, ok: true, value });
      await p;
    }
    lab.answer({ t: 'event', conn: 'ws-2', ch: 'terminal:exit', payload: { id: 8, exitCode: 0 } });
    await new Promise((r) => link.onEvent((conn, ch) => { if (ch === 'terminal:exit') r(); }));

    const pending = link.call('ws-1', 'a@x.com', 'profiles:load', [], AS);
    const pendingAgent = link.agentCall(AS, 'run_command', { session_id: 'x', command: 'sleep 100', timeout_ms: 100000 });
    await callFrame('profiles:load');
    const t0 = Date.now();
    lab.terminate();
    await expect(pending).rejects.toThrow('Lab Bench went offline.');
    await expect(pendingAgent).rejects.toThrow('Lab Bench went offline.');
    expect(Date.now() - t0).toBeLessThan(1000);
    expect(link.online()).toBe(false);
    const exits = seen.filter(([, ch]) => /:exit$/.test(ch));
    expect(exits).toEqual([
      ['ws-2', 'terminal:exit', { id: 8, exitCode: 0 }],
      ['ws-1', 'terminal:exit', { id: 7, exitCode: -1 }],
      ['ws-1', 'serial:exit', { id: 'serial-2', exitCode: -1 }],
    ]);
    // Offline is handled once, and later calls fail at once.
    link.replace();
    expect(seen.filter(([, ch]) => /:exit$/.test(ch))).toHaveLength(3);
    await expect(link.call('ws-1', 'a@x.com', 'x', [], AS)).rejects.toThrow('Lab Bench went offline.');
    await expect(link.agentCall(AS, 'list_sessions', {})).rejects.toThrow('Lab Bench went offline.');
  });

  test('a reply for an id never sent is dropped and logged', async () => {
    const p = link.call('ws-1', 'a@x.com', 'x', [], AS);
    const f = await callFrame('x');
    lab.answer({ t: 'reply', id: f.id + 100, ok: true, value: 'SECRET-VALUE' });
    lab.answer({ t: 'call', id: 1, ch: 'SECRET-CH' }); // not a lab frame
    lab.send('not json SECRET');
    lab.answer({ t: 'reply', id: f.id, ok: true, value: 'real' });
    expect(await p).toBe('real');
    // The same id again: no longer pending.
    lab.answer({ t: 'reply', id: f.id, ok: true, value: 'again' });
    await new Promise((r) => { const t = setInterval(() => { if (log.mock.calls.length >= 4) { clearInterval(t); r(); } }, 5); });
    const lines = log.mock.calls.map((c) => c[0]);
    expect(lines).toEqual([
      '[labs] Bench: dropped a reply for a call it was not asked',
      '[labs] Bench: dropped a frame (frame type not allowed from a lab)',
      '[labs] Bench: dropped a frame that is not JSON',
      '[labs] Bench: dropped a reply for a call it was not asked',
    ]);
    expect(lines.join('\n')).not.toMatch(/SECRET/);
    expect(link.online()).toBe(true);
  });

  test('replace() fails pending calls, ends open terminals, and closes the old socket', async () => {
    const seen = [];
    link.onEvent((conn, ch, p) => seen.push([conn, ch, p]));
    const p = link.call('ws-1', 'a@x.com', 'terminal:create', [{}], AS);
    const f = await callFrame('terminal:create');
    lab.answer({ t: 'reply', id: f.id, ok: true, value: { id: 3 } });
    await p;
    const q = link.call('ws-1', 'a@x.com', 'x', [], AS);
    const closed = new Promise((r) => lab.once('close', (code) => r(code)));
    link.replace();
    await expect(q).rejects.toThrow('Lab Bench went offline.');
    expect(seen).toEqual([['ws-1', 'terminal:exit', { id: 3, exitCode: -1 }]]);
    expect(await closed).toBe(4000);
  });

  test('a closed connection forgets its ids; an adopted terminal moves to the adopting conn', async () => {
    const seen = [];
    link.onEvent((conn, ch, p) => seen.push([conn, ch, p]));
    const reply = async (conn, ch, args, value) => {
      const p = link.call(conn, 'a@x.com', ch, args, AS);
      const f = await callFrame(ch);
      lab.frames.splice(lab.frames.indexOf(f), 1);
      lab.answer({ t: 'reply', id: f.id, ok: true, value });
      return p;
    };
    await reply('ws-1', 'terminal:create', [{}], { id: 1 });
    await reply('ws-2', 'terminal:create', [{}], { id: 2 });
    await reply('ws-3', 'terminal:adopt', [2], { success: true, lostOutput: false, authPending: false });
    link.close('ws-1');
    lab.terminate();
    await new Promise((r) => { const t = setInterval(() => { if (!link.online()) { clearInterval(t); r(); } }, 5); });
    expect(seen).toEqual([['ws-3', 'terminal:exit', { id: 2, exitCode: -1 }]]);
  });

  test('only a finite number or a non-empty string is recorded as an open id', async () => {
    const seen = [];
    link.onEvent((conn, ch, p) => seen.push([conn, ch, p]));
    const values = [{ id: 'serial-1' }, { id: '' }, { id: { x: 1 } }, { id: true }, { id: null }, { id: 5 }];
    for (const value of values) {
      const p = link.call('ws-1', 'a@x.com', 'serial:connect', [{}], AS);
      const f = await callFrame('serial:connect');
      lab.frames.splice(lab.frames.indexOf(f), 1);
      lab.answer({ t: 'reply', id: f.id, ok: true, value });
      await p;
    }
    lab.terminate();
    await new Promise((r) => { const t = setInterval(() => { if (!link.online()) { clearInterval(t); r(); } }, 5); });
    expect(seen).toEqual([
      ['ws-1', 'serial:exit', { id: 'serial-1', exitCode: -1 }],
      ['ws-1', 'serial:exit', { id: 5, exitCode: -1 }],
    ]);
  });

  test('a call larger than 1 MiB is refused without being sent', async () => {
    await expect(link.call('ws-1', 'a@x.com', 'x', ['y'.repeat(MAX_FRAME)], AS)).rejects.toThrow('Too large to send to lab Bench.');
    expect(link.online()).toBe(true);
  });
});

describe('createRemoteLink timers (fake socket, fake timers)', () => {
  const LAB = { id: 'abcdefgh', name: 'Bench' };
  function fakeWs() {
    const on = {};
    return {
      sent: [], readyState: 1, terminated: false,
      on: (ev, fn) => { (on[ev] = on[ev] || []).push(fn); },
      send(t) { this.sent.push(JSON.parse(t)); },
      terminate() { this.terminated = true; (on.close || []).forEach((fn) => fn()); },
      close() { (on.close || []).forEach((fn) => fn()); },
      fire: (ev, arg) => (on[ev] || []).forEach((fn) => fn(arg)),
    };
  }
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  test('two missed pongs mark offline (fake timers)', () => {
    const ws = fakeWs(); const log = jest.fn();
    const link = createRemoteLink({ ws, lab: LAB, log, pingMs: 20000 });
    const pings = () => ws.sent.filter((f) => f.t === 'ping').length;
    jest.advanceTimersByTime(20000);
    expect(pings()).toBe(1);
    ws.fire('message', JSON.stringify({ t: 'pong' }));
    jest.advanceTimersByTime(20000); // answered: no miss
    jest.advanceTimersByTime(20000); // miss 1
    expect(pings()).toBe(3);
    expect(link.online()).toBe(true);
    ws.fire('message', JSON.stringify({ t: 'pong' })); // a pong resets the count
    jest.advanceTimersByTime(20000);
    jest.advanceTimersByTime(20000); // miss 1
    expect(link.online()).toBe(true);
    expect(ws.terminated).toBe(false);
    jest.advanceTimersByTime(20000); // miss 2
    expect(link.online()).toBe(false);
    expect(ws.terminated).toBe(true);
    expect(log).toHaveBeenCalledWith('[labs] Bench offline (two missed pongs)');
    const sent = ws.sent.length;
    jest.advanceTimersByTime(100000);
    expect(ws.sent.length).toBe(sent); // no more pings once offline
  });

  test('a call with no reply fails after 30 s with "did not answer"', async () => {
    const ws = fakeWs();
    const link = createRemoteLink({ ws, lab: LAB });
    const p = link.call('ws-1', 'a@x.com', 'x', [], {});
    const settled = jest.fn();
    p.then(settled, settled);
    jest.advanceTimersByTime(29999);
    await Promise.resolve();
    expect(settled).not.toHaveBeenCalled();
    jest.advanceTimersByTime(1);
    await expect(p).rejects.toThrow('Lab Bench did not answer.');
    link.replace();
  });

  test('an agent call waits its tool timeout (max 120 s) + 10 s', async () => {
    expect(agentWaitMs({})).toBe(40000);
    expect(agentWaitMs(undefined)).toBe(40000);
    expect(agentWaitMs({ timeout_ms: 5000 })).toBe(15000);
    expect(agentWaitMs({ timeout_ms: 500000 })).toBe(130000);
    const ws = fakeWs();
    const link = createRemoteLink({ ws, lab: LAB, pingMs: 1e9 }); // no pongs in this test: keep liveness out of it
    const p = link.agentCall({ email: 'a@x.com' }, 'run_command', { command: 'x', timeout_ms: 500000 });
    const settled = jest.fn();
    p.then(settled, settled);
    jest.advanceTimersByTime(129999);
    await Promise.resolve();
    expect(settled).not.toHaveBeenCalled();
    jest.advanceTimersByTime(1);
    await expect(p).rejects.toThrow('Lab Bench did not answer.');
    link.replace();
  });

  test('agentCall timeoutMs replaces the tool wait; a timeout rejects with timedOut set', async () => {
    const ws = fakeWs();
    const link = createRemoteLink({ ws, lab: LAB, pingMs: 1e9 });
    const p = link.agentCall({ email: 'a@x.com' }, '__profile_names', {}, 5000);
    const settled = jest.fn();
    p.then(settled, settled);
    jest.advanceTimersByTime(4999);
    await Promise.resolve();
    expect(settled).not.toHaveBeenCalled();
    jest.advanceTimersByTime(1);
    const err = await p.catch((e) => e);
    expect(err.message).toBe('Lab Bench did not answer.');
    expect(err.timedOut).toBe(true);
    link.replace();
  });

  test('the local link ignores timeoutMs', async () => {
    const agent = { call: jest.fn(async () => 'ok'), dropPerson: jest.fn() };
    const local = createLocalLink({ rpc: { handle: jest.fn(), close: jest.fn(), dropPerson: jest.fn() }, agent });
    expect(await local.agentCall({ email: 'a@x.com' }, 'list_profiles', {}, 5)).toBe('ok');
    expect(agent.call).toHaveBeenCalledWith('a@x.com', 'list_profiles', {});
  });

  test('a socket that is not open makes the link offline at once', () => {
    const ws = { ...fakeWs(), readyState: 3 };
    const link = createRemoteLink({ ws, lab: LAB });
    expect(link.online()).toBe(false);
    expect(ws.sent).toEqual([]);
  });
});

describe('onOpened: a new id is known before the frames that follow its reply', () => {
  test('remote: the hook runs with the reply, before the next frame of the same read and before the call resolves', async () => {
    const on = {};
    const ws = {
      sent: [], readyState: 1,
      on: (ev, fn) => { (on[ev] = on[ev] || []).push(fn); },
      send(t) { this.sent.push(JSON.parse(t)); },
      close() { (on.close || []).forEach((fn) => fn()); },
      terminate() { this.close(); },
    };
    const fire = (frame) => (on.message || []).forEach((fn) => fn(JSON.stringify(frame)));
    const link = createRemoteLink({ ws, lab: { id: 'abcdefgh', name: 'Bench' } });
    const order = [];
    link.onEvent((conn, ch, p) => order.push(`event ${ch} ${p.id}`));
    const done = link.call('ws-1', 'a@x.com', 'terminal:create', [{}], {}, (v) => order.push(`opened ${v.id}`))
      .then((v) => order.push(`resolved ${v.id}`));
    const { id } = ws.sent.find((f) => f.t === 'call');
    // ws emits every frame of one socket read synchronously: the reply, then the first output.
    fire({ t: 'reply', id, ok: true, value: { id: 5 } });
    fire({ t: 'event', conn: 'ws-1', ch: 'terminal:data', payload: { id: 5, data: 'login: ' } });
    await done;
    expect(order).toEqual(['opened 5', 'event terminal:data 5', 'resolved 5']);
    // A refused call never runs the hook.
    const hook = jest.fn();
    const refused = link.call('ws-1', 'a@x.com', 'terminal:create', [{}], {}, hook);
    fire({ t: 'reply', id: ws.sent.filter((f) => f.t === 'call').pop().id, ok: false, error: 'no' });
    await expect(refused).rejects.toThrow('no');
    expect(hook).not.toHaveBeenCalled();
    ws.close(); // offline: clears the pinger
  });

  test('local: the hook runs with the value before the call resolves', async () => {
    const link = createLocalLink(fakes());
    const order = [];
    await link.call('ws-1', 'a@x.com', 'terminal:create', [], {}, (v) => order.push(`opened ${v.ch}`))
      .then(() => order.push('resolved'));
    expect(order).toEqual(['opened terminal:create', 'resolved']);
  });
});
