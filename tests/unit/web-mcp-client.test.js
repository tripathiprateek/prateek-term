'use strict';
/**
 * prateek-term-mcp: the small local MCP server people install (install.sh) so
 * Claude Code reaches the Prateek-Term server's MCP endpoint as THEM. It
 * forwards each JSON-RPC message from stdin to the endpoint with the person's
 * Cloudflare Access sign-in (cloudflared access token / login), or a service
 * token from the environment for headless runners, and explains setup failures.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { spawn } = require('child_process');
const { accessHeaders, forward, handleLine } = require('../../src/web/client/prateek-term-mcp');

const URL_ = 'https://mcp.example.com';
const JWT = 'aaa.bbb.ccc';

function fakeRun(script) {
  const calls = [];
  const run = async (args) => { calls.push(args); return script(args, calls); };
  return { run, calls };
}

describe('accessHeaders', () => {
  test('a runner\'s service token from the environment wins; cloudflared is not touched', async () => {
    const { run, calls } = fakeRun(() => ({ code: 0, stdout: JWT }));
    const h = await accessHeaders({ url: URL_, env: { CF_ACCESS_CLIENT_ID: 'id.access', CF_ACCESS_CLIENT_SECRET: 's' }, run });
    expect(h).toEqual({ 'CF-Access-Client-Id': 'id.access', 'CF-Access-Client-Secret': 's' });
    expect(calls).toHaveLength(0);
  });

  test('a cached sign-in is sent as cf-access-token', async () => {
    const { run, calls } = fakeRun(() => ({ code: 0, stdout: `${JWT}\n` }));
    expect(await accessHeaders({ url: URL_, env: {}, run })).toEqual({ 'cf-access-token': JWT });
    expect(calls[0]).toEqual(['access', 'token', `-app=${URL_}`]);
  });

  test('no sign-in yet: runs the browser login, then reads the token', async () => {
    const { run, calls } = fakeRun((args, all) => {
      if (args[1] === 'login') return { code: 0, stdout: 'A browser window should have opened' };
      return all.some((a) => a[1] === 'login') ? { code: 0, stdout: JWT } : { code: 1, stdout: 'Unable to find token for provided application.' };
    });
    expect(await accessHeaders({ url: URL_, env: {}, run })).toEqual({ 'cf-access-token': JWT });
    expect(calls.map((a) => a[1])).toEqual(['token', 'login', 'token']);
  });

  test('sign-in not finished: the error says what to do and gives the link', async () => {
    const { run } = fakeRun((args) => (args[1] === 'login'
      ? { code: 1, stdout: 'Please open https://team.cloudflareaccess.com/cdn-cgi/access/cli?x=1 in your browser' }
      : { code: 1, stdout: 'Unable to find token' }));
    await expect(accessHeaders({ url: URL_, env: {}, run })).rejects.toThrow(/did not complete[\s\S]*https:\/\/team\.cloudflareaccess\.com/);
  });

  test('cloudflared missing: says how to install it', async () => {
    const run = async () => { const e = new Error('spawn cloudflared ENOENT'); e.code = 'ENOENT'; throw e; };
    await expect(accessHeaders({ url: URL_, env: {}, run })).rejects.toThrow(/cloudflared is not installed/);
  });
});

describe('forward', () => {
  const reply = (status, body, type = 'application/json') => ({
    status, headers: { get: (k) => (k.toLowerCase() === 'content-type' ? type : null) }, text: async () => body,
  });
  const msg = { jsonrpc: '2.0', id: 1, method: 'tools/list' };

  test('posts the message with the access headers and returns the JSON reply', async () => {
    const seen = [];
    const fetch = async (url, init) => { seen.push({ url, init }); return reply(200, '{"jsonrpc":"2.0","id":1,"result":{}}'); };
    const r = await forward(msg, { url: URL_, headers: async () => ({ 'cf-access-token': JWT }), fetch });
    expect(r).toEqual({ jsonrpc: '2.0', id: 1, result: {} });
    expect(seen[0].init.headers).toMatchObject({ 'cf-access-token': JWT, accept: 'application/json, text/event-stream' });
    expect(seen[0].init.redirect).toBe('manual');
  });

  test('a notification (202, no body) produces no reply', async () => {
    const fetch = async () => reply(202, '');
    expect(await forward({ jsonrpc: '2.0', method: 'notifications/initialized' }, { url: URL_, headers: async () => ({}), fetch })).toBeNull();
  });

  test('an expired sign-in (redirect to the login page) signs in again once and retries', async () => {
    let n = 0; const fresh = [];
    const fetch = async () => (++n === 1 ? reply(302, '') : reply(200, '{"jsonrpc":"2.0","id":1,"result":{"ok":true}}'));
    const headers = async ({ refresh } = {}) => { fresh.push(!!refresh); return { 'cf-access-token': JWT }; };
    expect(await forward(msg, { url: URL_, headers, fetch })).toMatchObject({ result: { ok: true } });
    expect(fresh).toEqual([false, true]);
  });

  test('Cloudflare\'s Forbidden page becomes an explanation, not HTML', async () => {
    const fetch = async () => reply(403, '<html>Forbidden App AUD</html>', 'text/html');
    await expect(forward(msg, { url: URL_, headers: async () => ({}), fetch })).rejects.toThrow(/Cloudflare Access refused[\s\S]*access policy/);
  });

  test('the server\'s own refusal (plain text) is passed through', async () => {
    const fetch = async () => reply(403, 'Service token x.access is not linked to a person.', 'text/plain');
    await expect(forward(msg, { url: URL_, headers: async () => ({}), fetch })).rejects.toThrow(/not linked to a person/);
  });
});

test('handleLine: a failing request becomes a JSON-RPC error for that id; garbage is ignored', async () => {
  const out = [];
  const deps = { url: URL_, headers: async () => ({}), fetch: async () => { throw new Error('getaddrinfo ENOTFOUND'); }, write: (m) => out.push(m) };
  await handleLine('{"jsonrpc":"2.0","id":7,"method":"tools/list"}', deps);
  await handleLine('not json', deps);
  expect(out).toHaveLength(1);
  expect(out[0]).toMatchObject({ jsonrpc: '2.0', id: 7, error: { code: -32000 } });
  expect(out[0].error.message).toMatch(/Cannot reach/);
});

// The stub cloudflared is a #!/bin/sh script, which Windows cannot exec; the stdio path itself is covered above.
(process.platform === 'win32' ? test.skip : test)('end to end over stdio: the real script, a stub cloudflared and a local server', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pt-mcp-client-'));
  const stub = path.join(dir, 'cloudflared');
  fs.writeFileSync(stub, `#!/bin/sh\n[ "$2" = token ] && echo ${JWT} && exit 0\nexit 1\n`, { mode: 0o755 });
  const got = [];
  const server = http.createServer((req, res) => {
    let body = ''; req.on('data', (c) => { body += c; });
    req.on('end', () => {
      got.push({ token: req.headers['cf-access-token'], body: JSON.parse(body) });
      const m = JSON.parse(body);
      if (m.id === undefined) { res.writeHead(202).end(); return; }
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ jsonrpc: '2.0', id: m.id, result: { echoed: m.method } }));
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const child = spawn(process.execPath, [path.join(__dirname, '../../src/web/client/prateek-term-mcp.js')], {
    env: { ...process.env, PRATEEK_TERM_MCP_URL: `http://127.0.0.1:${server.address().port}/`, PRATEEK_TERM_CLOUDFLARED: stub, CF_ACCESS_CLIENT_ID: '', CF_ACCESS_CLIENT_SECRET: '' },
  });
  const lines = [];
  child.stdout.on('data', (d) => lines.push(...String(d).split('\n').filter(Boolean)));
  child.stdin.write('{"jsonrpc":"2.0","id":1,"method":"initialize","params":{}}\n');
  child.stdin.write('{"jsonrpc":"2.0","method":"notifications/initialized"}\n');
  child.stdin.write('{"jsonrpc":"2.0","id":2,"method":"tools/list"}\n');
  for (let i = 0; i < 50 && lines.length < 2; i++) await new Promise((r) => setTimeout(r, 100));
  child.kill();
  await new Promise((r) => server.close(r));
  fs.rmSync(dir, { recursive: true, force: true });
  const replies = lines.map((l) => JSON.parse(l)).sort((a, b) => a.id - b.id);
  expect(replies).toEqual([
    { jsonrpc: '2.0', id: 1, result: { echoed: 'initialize' } },
    { jsonrpc: '2.0', id: 2, result: { echoed: 'tools/list' } },
  ]);
  expect(got.every((g) => g.token === JWT)).toBe(true);
  expect(got).toHaveLength(3); // the notification was forwarded too, and produced no reply
}, 15000);
