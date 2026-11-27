'use strict';
/**
 * roll_call — the MCP server's self-check. Every link the other tools depend on is
 * called by name and must answer: this server, the token file, the app's bridge,
 * the token being accepted, AI-enabled profiles, and (optionally) one device.
 * Each no-show must say exactly how to fix it, and the tool itself must never throw.
 *
 * Runs the real server.js over stdio against a stand-in bridge, the same harness
 * as mcp-self-staleness.test.js. POSIX token layouts only (macOS/Linux).
 */

const { spawn } = require('child_process');
const http = require('http');
const net = require('net');
const fs = require('fs');
const os = require('os');
const path = require('path');

const REPO = path.join(__dirname, '../..');
const SERVER_SRC = path.join(REPO, 'src/mcp/server.js');

function fakeHome({ token = 'test-token' } = {}) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'mterm-rollcall-'));
  const dir = process.platform === 'darwin'
    ? path.join(home, 'Library', 'Application Support', 'prateek-term')
    : path.join(home, '.config', 'prateek-term');
  fs.mkdirSync(dir, { recursive: true });
  if (token) fs.writeFileSync(path.join(dir, 'mcp-token'), token);
  return home;
}

/** A stand-in bridge. `profiles` is what GET /profiles returns; `acceptToken` gates auth. */
function startFakeBridge({ profiles = [], acceptToken = true } = {}) {
  const srv = http.createServer((req, res) => {
    const send = (code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); };
    if (req.url === '/health') return send(200, { ok: true, version: '9.9.9' });
    if (!acceptToken || req.headers.authorization !== 'Bearer test-token') return send(401, { error: 'Unauthorized' });
    if (req.url === '/sessions') return send(200, [{ id: '1' }, { id: '2' }]);
    if (req.url === '/profiles') return send(200, profiles);
    return send(404, { error: 'not found' });
  });
  return new Promise((resolve) => srv.listen(0, '127.0.0.1', () => resolve({ srv, port: srv.address().port })));
}

/** A port with nothing listening on it. */
async function closedPort() {
  const srv = net.createServer();
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const { port } = srv.address();
  await new Promise((r) => srv.close(r));
  return port;
}

/** Start server.js, call one tool, return the text and whether it was flagged as an error. */
async function callTool(env, name, args = {}) {
  const child = spawn(process.execPath, [SERVER_SRC], {
    stdio: ['pipe', 'pipe', 'pipe'],
    env: { ...process.env, NODE_PATH: path.join(REPO, 'node_modules'), ...env },
  });
  let buf = '';
  const replies = new Map();
  child.stdout.on('data', (chunk) => {
    buf += chunk;
    let i;
    while ((i = buf.indexOf('\n')) !== -1) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      try { const m = JSON.parse(line); if (m.id) replies.get(m.id)?.(m); } catch { /* not JSON-RPC */ }
    }
  });
  const rpc = (id, method, params) => new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`no reply to ${method}`)), 10_000);
    replies.set(id, (m) => { clearTimeout(t); resolve(m); });
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
  });
  try {
    await rpc(1, 'initialize', { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'rollcall-test', version: '1' } });
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })}\n`);
    if (name === '__list__') return await rpc(2, 'tools/list', {});
    const msg = await rpc(2, 'tools/call', { name, arguments: args });
    return { text: (msg.result?.content || []).map((c) => c.text).join('\n'), isError: !!msg.result?.isError };
  } finally {
    child.kill();
  }
}

const POSIX = process.platform === 'darwin' || process.platform === 'linux';
const maybe = POSIX ? describe : describe.skip;

maybe('roll_call', () => {
  let bridge;
  afterEach(() => { if (bridge) bridge.srv.close(); bridge = null; });

  test('is offered to clients as a tool', async () => {
    const list = await callTool({ HOME: fakeHome() }, '__list__');
    const tool = list.result.tools.find((t) => t.name === 'roll_call');
    expect(tool).toBeDefined();
    expect(tool.inputSchema.properties.profileName).toBeDefined();
  });

  test('everything answers: all present, with the server version, app version and counts', async () => {
    bridge = await startFakeBridge({ profiles: [{ name: 'Pi', host: '127.0.0.1', port: 22, protocol: 'ssh' }] });
    const { text, isError } = await callTool({ HOME: fakeHome(), PRATEEK_TERM_PORT: String(bridge.port) }, 'roll_call');
    expect(isError).toBe(false);
    expect(text).toMatch(/PRESENT\s+MCP server\b.*version [0-9a-f]{12}/);
    expect(text).toMatch(/PRESENT\s+Prateek-Term app\b.*9\.9\.9/);
    expect(text).toMatch(/PRESENT\s+Token accepted\b.*2 open session/);
    expect(text).toMatch(/PRESENT\s+AI-enabled profiles\b.*1\b.*Pi/);
    expect(text).not.toMatch(/ABSENT/);
    expect(text).toMatch(/All present/);
  });

  test('no token file: says where it looked and which setting creates it', async () => {
    bridge = await startFakeBridge();
    const { text } = await callTool({ HOME: fakeHome({ token: null }), PRATEEK_TERM_PORT: String(bridge.port) }, 'roll_call');
    expect(text).toMatch(/ABSENT\s+Token file/);
    expect(text).toMatch(/mcp-token/);
    expect(text).toMatch(/Settings → AI \/ MCP/);
    expect(text).not.toMatch(/Settings → MCP\b/);
  });

  test('app not running: names the port and how to change it, and skips the checks that need it', async () => {
    const port = await closedPort();
    const { text, isError } = await callTool({ HOME: fakeHome(), PRATEEK_TERM_PORT: String(port) }, 'roll_call');
    expect(isError).toBe(false);
    expect(text).toMatch(new RegExp(`ABSENT\\s+Prateek-Term app.*${port}`));
    expect(text).toMatch(/PRATEEK_TERM_PORT/);
    expect(text).toMatch(/SKIPPED\s+Token accepted/);
    expect(text).toMatch(/[1-9]\d* missing/);
  });

  test('token rejected by the running app: a no-show with the fix, not a crash', async () => {
    bridge = await startFakeBridge({ acceptToken: false });
    const { text } = await callTool({ HOME: fakeHome(), PRATEEK_TERM_PORT: String(bridge.port) }, 'roll_call');
    expect(text).toMatch(/ABSENT\s+Token accepted/);
    expect(text).toMatch(/restart Prateek-Term/i);
  });

  test('no AI-enabled profile: says how to turn one on', async () => {
    bridge = await startFakeBridge({ profiles: [] });
    const { text } = await callTool({ HOME: fakeHome(), PRATEEK_TERM_PORT: String(bridge.port) }, 'roll_call');
    expect(text).toMatch(/ABSENT\s+AI-enabled profiles/);
    expect(text).toMatch(/AI chip/);
  });

  describe('with profileName: is the device itself reachable from here?', () => {
    test('a listening port answers', async () => {
      const device = net.createServer((s) => s.end());
      await new Promise((r) => device.listen(0, '127.0.0.1', r));
      try {
        bridge = await startFakeBridge({ profiles: [{ name: 'Lab', host: '127.0.0.1', port: device.address().port, protocol: 'ssh' }] });
        const { text } = await callTool({ HOME: fakeHome(), PRATEEK_TERM_PORT: String(bridge.port) }, 'roll_call', { profileName: 'Lab' });
        expect(text).toMatch(/PRESENT\s+Device "Lab"/);
      } finally { device.close(); }
    });

    test('a closed port is a no-show that names host and port', async () => {
      const port = await closedPort();
      bridge = await startFakeBridge({ profiles: [{ name: 'Lab', host: '127.0.0.1', port, protocol: 'ssh' }] });
      const { text } = await callTool({ HOME: fakeHome(), PRATEEK_TERM_PORT: String(bridge.port) }, 'roll_call', { profileName: 'Lab' });
      expect(text).toMatch(new RegExp(`ABSENT\\s+Device "Lab".*127\\.0\\.0\\.1:${port}`));
    });

    test('a jump-host or Cloudflare profile is not probed directly, and says why', async () => {
      bridge = await startFakeBridge({ profiles: [
        { name: 'Hop', host: '10.255.255.1', port: 22, protocol: 'ssh', proxyEnabled: true },
        { name: 'CF', host: 'x.example', port: 22, protocol: 'ssh', cloudflareAccess: true },
      ] });
      const env = { HOME: fakeHome(), PRATEEK_TERM_PORT: String(bridge.port) };
      expect((await callTool(env, 'roll_call', { profileName: 'Hop' })).text).toMatch(/SKIPPED\s+Device "Hop".*jump host/);
      expect((await callTool(env, 'roll_call', { profileName: 'CF' })).text).toMatch(/SKIPPED\s+Device "CF".*Cloudflare/);
    });

    test('an unknown or non-AI profile name is a no-show listing what is available', async () => {
      bridge = await startFakeBridge({ profiles: [{ name: 'Pi', host: '127.0.0.1', port: 22, protocol: 'ssh' }] });
      const { text } = await callTool({ HOME: fakeHome(), PRATEEK_TERM_PORT: String(bridge.port) }, 'roll_call', { profileName: 'Nope' });
      expect(text).toMatch(/ABSENT\s+Device "Nope".*Pi/);
    });
  });
});
