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
      expect(fs.statSync(key).mode & 0o777).toBe(0o600);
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

  test('a path escape is a 404, even for a signed-in person', async () => {
    await start(async () => ({ ok: true, email: 'you@example.com' }));
    expect((await get(port, '/%2e%2e/main/main.js')).status).toBe(404);
  });
});
