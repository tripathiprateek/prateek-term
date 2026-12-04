'use strict';
/**
 * The web server's own rules: nothing is served without a verified Cloudflare
 * Access identity, the page gets the browser shim before app.js, no URL can
 * reach outside the renderer folder or the five xterm packages, and commands
 * are built from the stored profile with port forwards always removed.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { createWebServer, staticFile, buildCommand } = require('../../src/web/server');

function get(port, urlPath) {
  return new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port, path: urlPath }, (res) => {
      let body = '';
      res.on('data', (c) => { body += c; });
      res.on('end', () => resolve({ status: res.statusCode, body, type: res.headers['content-type'], cache: res.headers['cache-control'] }));
    }).on('error', reject);
  });
}

test('a stored cloudflared path (the computer it was saved on) is ignored: the server uses its own PATH', () => {
  const cmd = buildCommand({
    protocol: 'ssh', host: 'ssh.example.com', username: 'pi', authType: 'password',
    cloudflareAccess: true, cloudflaredPath: '/opt/homebrew/bin/cloudflared',
  }, os.tmpdir());
  const proxy = cmd.args.find((a) => a.startsWith('ProxyCommand='));
  expect(proxy).toMatch(/^ProxyCommand=cloudflared /);
});

describe('static files', () => {
  test('the page, the shim, renderer files and the xterm packages resolve', () => {
    expect(staticFile('/')).toEqual({ index: true });
    expect(staticFile('/web-preload.js')).toMatch(/src[\\/]web[\\/]public[\\/]web-preload\.js$/);
    expect(staticFile('/js/app.js')).toMatch(/src[\\/]renderer[\\/]js[\\/]app\.js$/);
    expect(fs.existsSync(staticFile('/node_modules/@xterm/xterm/lib/xterm.js'))).toBe(true);
  });

  test('nothing outside the renderer folder or the xterm allowlist', () => {
    for (const p of ['/../main/main.js', '/%2e%2e/main/main.js', '/js/../../main/main.js',
      '/node_modules/@xterm/../../package.json', '/node_modules/lodash/index.js', '/node_modules/@xterm/evil/lib/x.js']) {
      expect(staticFile(p)).toBeNull();
    }
  });

  test('a backslash, raw or %5c-encoded, is refused (a Windows path separator must not escape)', () => {
    for (const p of ['/js\\..\\..\\main\\main.js', '/js%5c..%5c..%5cmain%5cmain.js', '/js%5C..%5C..%5Cmain%5Cmain.js',
      '/js%5capp.js', '/%5c..%5cmain%5cmain.js']) {
      expect(staticFile(p)).toBeNull();
    }
  });

  test('a malformed percent-encoding is refused, not thrown', () => {
    expect(staticFile('/js/%E0%A4%A.js')).toBeNull();
  });
});

describe('commands come from the stored profile', () => {
  const base = { id: 'p', name: 'n', host: '10.0.0.5', username: 'root', protocol: 'ssh' };

  test('ssh uses the stored host and never carries port forwards (they would listen on the Pi)', () => {
    const cmd = buildCommand({ ...base, portForwards: [{ enabled: true, type: 'dynamic', localPort: 1080 }] }, os.tmpdir());
    expect(cmd.command).toBe('ssh');
    expect(cmd.args).toContain('root@10.0.0.5');
    expect(cmd.args).not.toContain('-D');
  });

  test('a pasted key is written to a 0600 temp file that is cleaned up with the session', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'web-key-'));
    try {
      const cmd = buildCommand({ ...base, pemText: 'KEY' }, dir);
      const key = cmd._cleanupFiles.find((f) => f.startsWith(dir));
      expect(key).toBeDefined();
      if (process.platform !== 'win32') expect(fs.statSync(key).mode & 0o777).toBe(0o600); // Windows has no POSIX modes
      expect(cmd.args).toContain(key);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });

  test('protocols the web client cannot do yet are refused with a clear message', () => {
    expect(() => buildCommand({ ...base, protocol: 'serial' }, os.tmpdir())).toThrow(/not available in the web client/);
  });
});

describe('the HTTP server', () => {
  let server; let port;
  const start = async (identifyFn) => {
    server = createWebServer({ identify: identifyFn, onSocket: () => {} });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    port = server.address().port;
  };
  afterEach(() => new Promise((r) => (server ? server.close(r) : r())));

  test('nothing is served without a verified Access identity', async () => {
    await start(async () => ({ ok: false, reason: 'bad signature' }));
    for (const p of ['/', '/js/app.js', '/web-preload.js']) {
      const r = await get(port, p);
      expect(r.status).toBe(403);
      expect(r.body).not.toMatch(/<script/);
    }
  });

  test('a signed-in person gets the page with the shim loaded before app.js', async () => {
    await start(async () => ({ ok: true, email: 'you@example.com' }));
    const r = await get(port, '/');
    expect(r.status).toBe(200);
    expect(r.type).toMatch(/text\/html/);
    expect(r.body.indexOf('src="web-preload.js?v=')).toBeGreaterThan(-1);
    expect(r.body.indexOf('src="web-preload.js?v=')).toBeLessThan(r.body.indexOf('src="js/app.js?v='));
  });

  test('a deploy reaches browsers: versioned script URLs, and files revalidate (no-cache)', async () => {
    await start(async () => ({ ok: true, email: 'you@example.com' }));
    const page = await get(port, '/');
    expect(page.body).toMatch(/href="css\/style\.css\?v=\w+"/);
    for (const p of ['/web-preload.js?v=1', '/js/app.js', '/node_modules/@xterm/xterm/lib/xterm.js']) {
      const r = await get(port, p);
      expect([p, r.status, r.cache]).toEqual([p, 200, 'no-cache']);
    }
  });

  test('every renderer script and the shim carry the per-start version, so a deploy reaches browsers', async () => {
    await start(async () => ({ ok: true, email: 'you@example.com' }));
    const page = await get(port, '/');
    const v = /src="js\/app\.js\?v=(\w+)"/.exec(page.body)[1];
    for (const src of ['js/members-ui.js', 'js/labs-ui.js', 'js/app.js', 'web-preload.js']) {
      expect(page.body).toContain(`src="${src}?v=${v}"`);
    }
    expect(page.body).not.toMatch(/src="js\/[^"?]+\.js"/);   // no renderer script left unversioned
  });

  test('a path escape is a 404, even for a signed-in person', async () => {
    await start(async () => ({ ok: true, email: 'you@example.com' }));
    expect((await get(port, '/%2e%2e/main/main.js')).status).toBe(404);
  });
});

describe('WebSocket upgrades', () => {
  let server; let port; let onSocket; let accepted = [];
  const start = async (identifyFn) => {
    onSocket = jest.fn((req, socket) => {
      accepted.push(socket);
      socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n');
    });
    server = createWebServer({ identify: identifyFn, onSocket });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    port = server.address().port;
  };
  afterEach(() => {
    // An upgraded socket is no longer the HTTP server's: end it here, or close() waits on it.
    for (const s of accepted) s.destroy();
    accepted = [];
    return new Promise((r) => (server ? server.close(r) : r()));
  });
  const signedIn = async () => ({ ok: true, email: 'you@example.com' });
  const sameOrigin = () => `http://127.0.0.1:${port}`;

  /** A raw upgrade request: resolves {status} (101 when upgraded) or {closed} when the socket just ends. */
  function upgrade({ urlPath = '/ws', origin } = {}) {
    return new Promise((resolve) => {
      const headers = { Connection: 'Upgrade', Upgrade: 'websocket', 'Sec-WebSocket-Version': '13', 'Sec-WebSocket-Key': 'dGhlIHNhbXBsZSBub25jZQ==' };
      if (origin !== undefined) headers.Origin = origin;
      const req = http.request({ host: '127.0.0.1', port, path: urlPath, headers });
      req.on('upgrade', (res, socket) => { socket.destroy(); resolve({ status: res.statusCode }); });
      req.on('response', (res) => { res.resume(); resolve({ status: res.statusCode }); });
      req.on('error', (e) => resolve({ closed: e.code }));
      req.end();
    });
  }
  const refused = (r) => r.status === 403 || r.closed !== undefined;

  test('a signed-in, same-origin upgrade on /ws reaches onSocket with the person\'s email', async () => {
    await start(signedIn);
    expect(await upgrade({ origin: sameOrigin() })).toEqual({ status: 101 });
    expect(onSocket).toHaveBeenCalledTimes(1);
    expect(onSocket.mock.calls[0][3]).toBe('you@example.com');
  });

  test('a query string on /ws is still /ws', async () => {
    await start(signedIn);
    expect(await upgrade({ urlPath: '/ws?x=1', origin: sameOrigin() })).toEqual({ status: 101 });
    expect(onSocket).toHaveBeenCalledTimes(1);
  });

  test('a foreign Origin is refused (cross-site WebSocket hijacking)', async () => {
    await start(signedIn);
    for (const origin of ['https://evil.example.com', `http://127.0.0.1:${port + 1}`, 'null', 'not a url']) {
      const r = await upgrade({ origin });
      expect([origin, refused(r)]).toEqual([origin, true]);
    }
    expect(onSocket).not.toHaveBeenCalled();
  });

  test('a missing Origin is refused', async () => {
    await start(signedIn);
    expect(refused(await upgrade({}))).toBe(true);
    expect(onSocket).not.toHaveBeenCalled();
  });

  test('a path other than /ws is refused', async () => {
    await start(signedIn);
    for (const urlPath of ['/', '/ws/', '/wsx', '/api/ws', '/WS']) {
      const r = await upgrade({ urlPath, origin: sameOrigin() });
      expect([urlPath, refused(r)]).toEqual([urlPath, true]);
    }
    expect(onSocket).not.toHaveBeenCalled();
  });

  test('a request that is not signed in is refused, even same-origin on /ws', async () => {
    await start(async () => ({ ok: false, reason: 'bad signature' }));
    expect(await upgrade({ origin: sameOrigin() })).toEqual({ status: 403 });
    expect(onSocket).not.toHaveBeenCalled();
  });

  test('an identify that throws is refused, not crashed', async () => {
    await start(async () => { throw new Error('certs unreachable'); });
    expect(refused(await upgrade({ origin: sameOrigin() }))).toBe(true);
    expect(onSocket).not.toHaveBeenCalled();
  });

  test('the ws client: same-origin connects, a foreign origin gets 403', async () => {
    const WebSocket = require('ws');
    await start(signedIn);
    const open = await new Promise((resolve) => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, { origin: sameOrigin() });
      ws.on('upgrade', () => { ws.terminate(); resolve('upgraded'); });
      ws.on('error', (e) => resolve(e.message));
    });
    expect(open).toBe('upgraded');
    const foreign = await new Promise((resolve) => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, { origin: 'https://evil.example.com' });
      ws.on('unexpected-response', (req, res) => { resolve(res.statusCode); req.destroy(); });
      ws.on('upgrade', () => { ws.terminate(); resolve('upgraded'); });
      ws.on('error', (e) => resolve(e.message));
    });
    expect(foreign).toBe(403);
    expect(onSocket).toHaveBeenCalledTimes(1);
  });
});
