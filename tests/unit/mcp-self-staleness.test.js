'use strict';
/**
 * A replaced server.js must not keep serving the code it was started with.
 *
 * The MCP server is spawned by the AI client (Claude Desktop, Claude Code,
 * Antigravity…), never by Prateek-Term, so quitting and relaunching the app does
 * nothing to it. Observed directly: five server processes were running at once from
 * three different clients, the oldest two days old, while the app had been restarted
 * twice in between. `mcp:register` rewrites the file on upgrade, so a fix lands on
 * disk and the running process goes on answering with the old behaviour — which is
 * exactly what happened while diagnosing the "Session not found" report: the fix was
 * already installed and the live server still returned the superseded error.
 *
 * These tests run the real server.js as a child process over stdio and speak actual
 * JSON-RPC to it. No Prateek-Term instance is needed: both calls used here are
 * answered before the server ever reaches for the HTTP bridge.
 */

const { spawn } = require('child_process');
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');

const REPO = path.join(__dirname, '../..');
const SERVER_SRC = path.join(REPO, 'src/mcp/server.js');

/** A disposable copy, so the test can replace it without touching the real file. */
function makeCopy() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mterm-stale-'));
  const file = path.join(dir, 'server.js');
  fs.copyFileSync(SERVER_SRC, file);
  return { dir, file };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Move the mtime and change nothing else. This is what the Register button does: it
 * re-copies server.js unconditionally, so the mtime moves while every byte stays put.
 */
function touchNewer(file) {
  const t = new Date(Date.now() + 10_000);
  fs.utimesSync(file, t, t);
}

/** Put different code under a running process, the way a new build's launch does. */
function replaceWithNewCode(file) {
  fs.appendFileSync(file, '\n// a later build\n');
  touchNewer(file);                        // so the mtime moves even on a coarse clock
}

/** A stand-in for the app's bridge: status for session 1 answers after delayMs, the rest 404s at once. */
function startFakeBridge(delayMs) {
  const srv = http.createServer((req, res) => {
    const send = (code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); };
    if (req.url === '/sessions/1/status') {
      setTimeout(() => send(200, { id: '1', state: 'idle', alive: true, prompt: null, pendingCommands: 0 }), delayMs);
    } else {
      send(404, { error: 'Session not found' });
    }
  });
  return new Promise((resolve) => srv.listen(0, '127.0.0.1', () => resolve({ srv, port: srv.address().port })));
}

/** A HOME holding a token where server.js looks for one (POSIX layouts only). */
function fakeHome() {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'mterm-home-'));
  const dir = process.platform === 'darwin'
    ? path.join(home, 'Library', 'Application Support', 'prateek-term')
    : path.join(home, '.config', 'prateek-term');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'mcp-token'), 'test-token');
  return home;
}

/**
 * Start the server and speak JSON-RPC to it over stdio.
 * NODE_PATH lets the copy resolve the SDK from the repo without living in it.
 */
function startServer(file, extraEnv = {}) {
  const child = spawn(process.execPath, [file], {
    stdio: ['pipe', 'pipe', 'pipe'],
    env: { ...process.env, NODE_PATH: path.join(REPO, 'node_modules'), ...extraEnv },
  });

  let stderr = '';
  child.stderr.on('data', (d) => { stderr += d; });

  const pending = new Map();
  let buf = '';
  child.stdout.on('data', (chunk) => {
    buf += chunk;
    let i;
    while ((i = buf.indexOf('\n')) !== -1) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (!line) continue;
      let msg;
      try { msg = JSON.parse(line); } catch { continue; }
      const settle = pending.get(msg.id);
      if (settle) { pending.delete(msg.id); settle(msg); }
    }
  });

  let nextId = 1;
  const call = (method, params) => new Promise((resolve, reject) => {
    const id = nextId++;
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error(`no reply to ${method} within 10s — stderr: ${stderr.slice(-400)}`));
    }, 10_000);
    pending.set(id, (m) => { clearTimeout(timer); resolve(m); });
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
  });

  // Several requests in ONE write, so the server sees them in the same chunk.
  const callBatch = (reqs) => {
    const lines = [];
    const replies = reqs.map(([method, params]) => new Promise((resolve, reject) => {
      const id = nextId++;
      const timer = setTimeout(() => { pending.delete(id); reject(new Error(`no reply to ${method}`)); }, 10_000);
      pending.set(id, (m) => { clearTimeout(timer); resolve(m); });
      lines.push(JSON.stringify({ jsonrpc: '2.0', id, method, params }));
    }));
    child.stdin.write(`${lines.join('\n')}\n`);
    return Promise.all(replies);
  };

  const exited = new Promise((resolve) => child.on('exit', (code) => resolve(code)));

  const ready = call('initialize', {
    protocolVersion: '2024-11-05',
    capabilities: {},
    clientInfo: { name: 'staleness-test', version: '1' },
  }).then((res) => {
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })}\n`);
    return res;
  });

  return { child, call, callBatch, ready, exited, stderr: () => stderr };
}

/** The text of a tool result, however the SDK wrapped it. */
function resultText(msg) {
  return (msg?.result?.content || []).map((c) => c.text).join('\n');
}

describe('a server whose file has been replaced steps aside', () => {
  let copy, server;

  beforeEach(() => { copy = makeCopy(); });

  afterEach(() => {
    if (server) {
      // Close the pipes too — a live stdin keeps the event loop open and jest
      // then warns that it could not exit.
      try { server.child.stdin.end(); } catch { /* already closed */ }
      try { server.child.kill('SIGKILL'); } catch { /* already gone */ }
      server = null;
    }
    if (copy) { try { fs.rmSync(copy.dir, { recursive: true, force: true }); } catch { /* already gone */ } copy = null; }
  });

  test('an untouched server answers normally — the check does not fire at startup', async () => {
    server = startServer(copy.file);
    await server.ready;

    const res = await server.call('tools/call', {
      name: 'get_status',
      arguments: { session_id: 'not a valid id' },
    });

    // The session_id guard answers this, which proves the server is live and that
    // nothing reported staleness on a file nobody had touched.
    expect(resultText(res)).toMatch(/session_id must be an id/);
    expect(resultText(res)).not.toMatch(/updated on disk/);
  }, 30000);

  test('once the file is replaced, the next call says so and the process exits', async () => {
    server = startServer(copy.file);
    await server.ready;

    // Prove it is healthy before the swap, or a passing test proves nothing.
    const before = await server.call('tools/call', {
      name: 'get_status', arguments: { session_id: 'not a valid id' },
    });
    expect(resultText(before)).not.toMatch(/updated on disk/);

    replaceWithNewCode(copy.file);

    const after = await server.call('tools/call', {
      name: 'get_status', arguments: { session_id: '1' },
    });

    // The caller must learn WHY, not just lose the connection.
    expect(resultText(after)).toMatch(/updated on disk/);
    expect(resultText(after)).toMatch(/re-run the call/i);
    expect(after.result.isError).toBe(true);

    // …and then the process must actually go, or the client never respawns it.
    let giveUp;
    const code = await Promise.race([
      server.exited,
      new Promise((r) => { giveUp = setTimeout(() => r('still running'), 5000); }),
    ]);
    clearTimeout(giveUp);   // or the timer outlives the test and jest cannot exit
    expect(code).toBe(0);
  }, 30000);

  test('the reply arrives before the exit, not instead of it', async () => {
    // Regression guard for the obvious wrong implementation: exit on detection, and
    // the caller gets a bare transport error with nothing to act on.
    server = startServer(copy.file);
    await server.ready;
    replaceWithNewCode(copy.file);

    const res = await server.call('tools/call', {
      name: 'get_status', arguments: { session_id: '1' },
    });
    expect(res.result).toBeDefined();
    expect(resultText(res)).toMatch(/updated on disk/);
  }, 30000);

  test('a stale server can still list its tools', async () => {
    // Listing is harmless and helps a client recover; only tool CALLS stand down.
    server = startServer(copy.file);
    await server.ready;
    replaceWithNewCode(copy.file);

    const res = await server.call('tools/list', {});
    const names = (res.result?.tools || []).map((t) => t.name);
    expect(names).toContain('connect');
    expect(names).toContain('run_command');
  }, 30000);
});

describe('the check never costs a call it should not', () => {
  const itPosix = process.platform === 'win32' ? test.skip : test;   // the fake HOME is a POSIX layout
  let copy, server, bridge, home;

  beforeEach(() => { copy = makeCopy(); });
  afterEach(() => {
    if (server) { try { server.child.stdin.end(); } catch { /* closed */ } try { server.child.kill('SIGKILL'); } catch { /* gone */ } server = null; }
    if (bridge) { try { bridge.srv.closeAllConnections(); bridge.srv.close(); } catch { /* closed */ } bridge = null; }
    for (const d of [copy && copy.dir, home]) { if (d) { try { fs.rmSync(d, { recursive: true, force: true }); } catch { /* gone */ } } }
    copy = null; home = null;
  });

  async function startWithBridge(delayMs) {
    bridge = await startFakeBridge(delayMs);
    home = fakeHome();
    server = startServer(copy.file, { HOME: home, XDG_CONFIG_HOME: '', PRATEEK_TERM_PORT: String(bridge.port) });
    await server.ready;
  }

  test('a touch with identical bytes is not an update — the Register button re-copies without changing a byte', async () => {
    server = startServer(copy.file);
    await server.ready;

    touchNewer(copy.file);
    for (let n = 0; n < 3; n += 1) {
      const res = await server.call('tools/call', { name: 'get_status', arguments: { session_id: 'not a valid id' } });
      expect(resultText(res)).toMatch(/session_id must be an id/);
      expect(resultText(res)).not.toMatch(/updated on disk/);
    }
    expect(server.child.exitCode).toBeNull();

    // Ignoring the touch must not have blinded it to a real change.
    replaceWithNewCode(copy.file);
    const after = await server.call('tools/call', { name: 'get_status', arguments: { session_id: '1' } });
    expect(resultText(after)).toMatch(/updated on disk/);
  }, 30000);

  test('an unreadable file is treated as unchanged: delete the copy and the server carries on', async () => {
    server = startServer(copy.file);
    await server.ready;
    fs.unlinkSync(copy.file);
    const res = await server.call('tools/call', { name: 'get_status', arguments: { session_id: 'not a valid id' } });
    expect(resultText(res)).toMatch(/session_id must be an id/);
    expect(resultText(res)).not.toMatch(/updated on disk/);
    expect(server.child.exitCode).toBeNull();
  }, 30000);

  // chmod does nothing to root, which would make this test pass for the wrong reason.
  const itNonRoot = process.platform === 'win32' || (process.getuid && process.getuid() === 0) ? test.skip : test;

  itNonRoot('a file that can be stat-ed but not read is not mistaken for new code', async () => {
    // The window mid-replace, or a permissions error: the mtime has moved so the server looks,
    // but it cannot read the bytes to compare. Guessing "different" would exit on a hiccup.
    server = startServer(copy.file);
    await server.ready;
    fs.chmodSync(copy.file, 0o000);
    touchNewer(copy.file);
    const res = await server.call('tools/call', { name: 'get_status', arguments: { session_id: 'not a valid id' } });
    expect(resultText(res)).toMatch(/session_id must be an id/);
    expect(resultText(res)).not.toMatch(/updated on disk/);
    expect(server.child.exitCode).toBeNull();
  }, 30000);

  itPosix('a call arriving while another is in flight does not kill it', async () => {
    // run_command can wait 120s and upload/download 300s. An agent polling get_status while
    // one is running must not take it down just because the file changed.
    await startWithBridge(1200);
    const slow = server.call('tools/call', { name: 'get_status', arguments: { session_id: '1' } });
    await sleep(250);
    replaceWithNewCode(copy.file);

    const second = await server.call('tools/call', { name: 'get_status', arguments: { session_id: '2' } });
    expect(resultText(second)).not.toMatch(/updated on disk/);       // served normally: a call is mid-flight
    expect(resultText(await slow)).toMatch(/Session 1: idle/);       // and the long call was not cut off
    expect(server.child.exitCode).toBeNull();

    // Once idle, the next call gets the notice and the process goes.
    const idle = await server.call('tools/call', { name: 'get_status', arguments: { session_id: '2' } });
    expect(resultText(idle)).toMatch(/updated on disk/);
  }, 30000);

  itPosix('the exit waits for a call that was already running when the notice went out', async () => {
    // Two requests in one chunk: the first gets the notice, the second is already being
    // served when the 250ms exit timer fires and is slower than it.
    await startWithBridge(1200);
    replaceWithNewCode(copy.file);

    const [notice, slow] = await server.callBatch([
      ['tools/call', { name: 'get_status', arguments: { session_id: '2' } }],
      ['tools/call', { name: 'get_status', arguments: { session_id: '1' } }],
    ]);
    expect(resultText(notice)).toMatch(/updated on disk/);
    expect(resultText(slow)).toMatch(/Session 1: idle/);

    let giveUp;
    const code = await Promise.race([server.exited, new Promise((r) => { giveUp = setTimeout(() => r('still running'), 5000); })]);
    clearTimeout(giveUp);
    expect(code).toBe(0);
  }, 30000);
});
