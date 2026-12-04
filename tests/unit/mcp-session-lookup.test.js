'use strict';
/**
 * An id from `connect` resolves in every per-session route — and a rejection
 * says enough to diagnose itself.
 *
 * Reported as "MCP connect opens a session that every other session tool
 * reports as Session not found", 100% reproducible for the reporter, blocking
 * every MCP terminal workflow. It did not reproduce here: the reporter's own
 * live session ids (12, then 15) ran commands fine from a second MCP client and
 * from raw HTTP, minutes after failing for them. Their client reaches the
 * bridge through a proxy, so the id it believes it sent is not evidence of
 * what arrived.
 *
 * Two things came out of that, and this file pins both.
 *
 * 1. The lookup contract they suspected was broken. `list_sessions` and the
 *    per-session routes read the SAME map with the SAME string keys, so an id
 *    that lists must also resolve. There was no test driving an id end to end
 *    through those routes, which is how a report like this could stand with
 *    nothing to refute it. The first suite is the reporter's own suggested
 *    test, run against the real bridge with the id passed as a string, the way
 *    an MCP client sends it.
 *
 * 2. The rejection was silent. All five per-session routes returned the same
 *    404 with no log line, so a reproducible failure left nothing behind. The
 *    second suite pins that a rejection now records BOTH halves of the
 *    comparison — what was asked for and what the bridge holds. Either half
 *    alone is useless: "asked for 15" cannot distinguish a client sending the
 *    wrong id from a bridge that lost the right one.
 */

const http = require('http');

function freshBridge() {
  const key = require.resolve('../../src/main/http-bridge');
  delete require.cache[key];
  return require('../../src/main/http-bridge');
}

function req(port, method, urlPath, token, payload) {
  return new Promise((resolve, reject) => {
    const data = payload === undefined ? null : JSON.stringify(payload);
    const r = http.request({
      hostname: '127.0.0.1', port, path: urlPath, method,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
        ...(data ? { 'Content-Length': Buffer.byteLength(data) } : {}),
      },
    }, (res) => {
      let b = ''; res.on('data', (c) => { b += c; });
      res.on('end', () => {
        try { resolve({ status: res.statusCode, body: JSON.parse(b) }); }
        catch { resolve({ status: res.statusCode, body: b }); }
      });
    });
    r.on('error', reject);
    if (data) r.write(data);
    r.end();
  });
}

function startBound(bridge, o) {
  bridge.start(o);
  return new Promise((resolve, reject) => {
    let tries = 0;
    const t = setInterval(() => {
      const p = bridge.getPort();
      if (p > 0) { clearInterval(t); resolve(p); }
      else if (++tries > 100) { clearInterval(t); reject(new Error('bridge never bound')); }
    }, 10);
  });
}

/**
 * A PTY that draws a prompt and answers the DONE-marker probe, so run_command
 * completes the same way it does against a real shell.
 */
function wiring(ref, errLog) {
  const terminals = new Map();
  return {
    terminals,
    serialConns: new Map(),
    loadProfiles: () => [],
    saveProfiles: () => {}, broadcastProfilesChanged: () => {},
    connectProfile: () => Promise.resolve({ command: 'bash', args: ['-l'], env: {}, _cleanupFiles: [] }),
    spawnPty: () => {
      terminals.set(1, { kill() {} });
      setImmediate(() => ref.current.appendOutput('1', 'testbox:~$ '));
      return Promise.resolve({ id: '1' });
    },
    writeInput: (_id, data) => {
      const m = /(MTERM_DONE_[0-9a-f]+:)/.exec(String(data));
      if (m) setImmediate(() => ref.current.appendOutput('1', `\nok\n${m[1]}0_MTERM_END`));
    },
    killSession: () => { terminals.delete(1); },
    listSerialPorts: () => Promise.resolve([]),
    serialConnect: () => Promise.resolve({ id: 's1' }),
    serialWrite: () => {}, serialClose: () => {},
    getVersion: () => '1.0.0-test',
    port: 0,
    log: () => {},
    logErr: (m) => errLog.push(String(m)),
  };
}

describe('a connected session resolves in every per-session route', () => {
  let bridge, port, token;
  const ref = { current: null };
  const errLog = [];

  beforeEach(async () => {
    errLog.length = 0;
    bridge = freshBridge();
    ref.current = bridge;
    port = await startBound(bridge, wiring(ref, errLog));
    token = bridge.getToken();
  });

  afterEach(() => { try { bridge.stop(); } catch { /* already down */ } });

  // The reporter's own suggested test, with the id passed as a string.
  test('connect → status → run → read_output → list, all with the string id', async () => {
    const opened = await req(port, 'POST', '/sessions', token, { protocol: 'local' });
    expect(opened.status).toBe(201);

    const id = opened.body.id;
    // An MCP client sends session_id as a string; the bridge must hand one back.
    expect(typeof id).toBe('string');

    const status = await req(port, 'GET', `/sessions/${id}/status`, token);
    expect(status.status).toBe(200);
    expect(['idle', 'busy']).toContain(status.body.state);

    const run = await req(port, 'POST', `/sessions/${id}/run`, token, { command: 'echo ok' });
    expect(run.status).toBe(200);
    expect(String(run.body.output)).toMatch(/^ok$/m);

    const out = await req(port, 'GET', `/sessions/${id}/output`, token);
    expect(out.status).toBe(200);

    const list = await req(port, 'GET', '/sessions', token);
    expect(list.body.map((s) => s.id)).toContain(id);

    // The claim under dispute: listing and resolving must never disagree.
    for (const r of [status, run, out]) expect(r.status).not.toBe(404);
  }, 30000);

  test('the id that lists is the id that resolves — no type coercion in between', async () => {
    const opened = await req(port, 'POST', '/sessions', token, { protocol: 'local' });
    const listed = (await req(port, 'GET', '/sessions', token)).body[0].id;
    expect(listed).toBe(opened.body.id);
    // Taking the id straight from list_sessions must work, not just the one
    // connect returned — they are the same key, or this bug is real.
    expect((await req(port, 'GET', `/sessions/${listed}/status`, token)).status).toBe(200);
  }, 30000);
});

describe('a rejected session id explains itself in the log', () => {
  let bridge, port, token;
  const ref = { current: null };
  const errLog = [];

  beforeEach(async () => {
    errLog.length = 0;
    bridge = freshBridge();
    ref.current = bridge;
    port = await startBound(bridge, wiring(ref, errLog));
    token = bridge.getToken();
  });

  afterEach(() => { try { bridge.stop(); } catch { /* already down */ } });

  test('an unknown id is logged with what was asked for AND what is held', async () => {
    await req(port, 'POST', '/sessions', token, { protocol: 'local' });   // id "1" exists
    const r = await req(port, 'GET', '/sessions/999/status', token);
    expect(r.status).toBe(404);

    const line = errLog.find((l) => l.includes('[session lookup]'));
    expect(line).toBeDefined();

    // Both halves, or the line cannot tell a wrong-id client from a lost
    // session. Mutation-tested: dropping either one fails this test.
    expect(line).toContain('asked="999"');     // JSON-quoted, so whitespace shows
    expect(line).toMatch(/held=\[[^\]]*1[^\]]*\]/);
    expect(line).toContain('/sessions/999/status');
  }, 30000);

  test('every per-session route logs its rejection, not just one of them', async () => {
    const routes = [
      ['POST',   '/sessions/999/run',    { command: 'x' }],
      ['POST',   '/sessions/999/input',  { data: 'x' }],
      ['GET',    '/sessions/999/output', undefined],
      ['GET',    '/sessions/999/status', undefined],
      ['DELETE', '/sessions/999',        undefined],
    ];
    for (const [method, path, body] of routes) {
      errLog.length = 0;
      const r = await req(port, method, path, token, body);
      expect(r.status).toBe(404);
      expect(errLog.some((l) => l.includes('[session lookup]'))).toBe(true);
    }
  }, 30000);

  test('an id that differs only by whitespace is visibly different in the log', async () => {
    await req(port, 'POST', '/sessions', token, { protocol: 'local' });
    const r = await req(port, 'GET', '/sessions/%201/status', token);   // " 1"
    expect(r.status).toBe(404);
    const line = errLog.find((l) => l.includes('[session lookup]'));
    // The whole point of quoting: a padded id is indistinguishable unquoted.
    expect(line).toContain('asked=" 1"');
    expect(line).toContain('len=2');
  }, 30000);
});
