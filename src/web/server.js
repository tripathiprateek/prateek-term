'use strict';
/**
 * Prateek-Term web server — Milestone 1.
 *
 * Serves the desktop renderer (src/renderer) to a browser, with a shim
 * (public/web-preload.js) standing in for the Electron preload: the same
 * window.terminalAPI, carried over a WebSocket to rpc.js. Terminals are the
 * same session-manager.js the desktop uses; commands come from ssh-utils.js.
 *
 * It listens on loopback behind a Cloudflare Tunnel and serves nothing — not
 * even the page — without a verified Cloudflare Access identity (access-auth).
 *
 * Config (environment):
 *   CF_ACCESS_TEAM  e.g. dabdemo.cloudflareaccess.com           (required)
 *   CF_ACCESS_AUD   the Access application's audience tag        (required)
 *   PORT            default 8790          HOST  default 127.0.0.1
 *   DATA_DIR        default ~/.prateek-term-web (per-person profiles, 0700)
 *   LABS_PORT       default 8788: where remote lab agents dial in (same HOST)
 *
 * main() runs the multi-lab hub (hub.js): this server's own devices are the
 * lab "local", and remote labs dial in to the labs endpoint.
 */

const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const ssh = require('../main/ssh-utils');

const RENDERER = path.join(__dirname, '..', 'renderer');
const PUBLIC = path.join(__dirname, 'public');
const XTERM_PACKAGES = new Set([
  '@xterm/xterm', '@xterm/addon-fit', '@xterm/addon-web-links', '@xterm/addon-search', '@xterm/addon-serialize',
]);
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.ttf': 'font/ttf',
};

const log = (msg) => process.stderr.write(`${new Date().toISOString()} ${msg}\n`);

/** Map a URL path to a file the browser may load, or null. Never escapes the allowed folders. */
function staticFile(urlPath) {
  let decoded;
  try { decoded = decodeURIComponent(String(urlPath).split('?')[0]); } catch { return null; }
  // No legitimate request needs a parent segment or a backslash; refuse outright.
  if (decoded.includes('\\') || decoded.split('/').includes('..')) return null;
  if (decoded === '/' || decoded === '/index.html') return { index: true };
  if (decoded === '/web-preload.js') return path.join(PUBLIC, 'web-preload.js');
  const xterm = /^\/node_modules\/(@xterm\/[a-z-]+)\/(lib|css)\/([\w.-]+)$/.exec(decoded);
  if (xterm) {
    if (!XTERM_PACKAGES.has(xterm[1])) return null;
    try { return path.join(path.dirname(require.resolve(`${xterm[1]}/package.json`)), xterm[2], xterm[3]); } catch { return null; }
  }
  if (decoded.startsWith('/node_modules/')) return null;
  const full = path.resolve(RENDERER, `.${path.posix.normalize(decoded)}`);
  return full.startsWith(RENDERER + path.sep) ? full : null;
}

/**
 * The command for a stored profile. Port forwards are always dropped: they would
 * listen on the Pi, not the person's computer (a device web-page proxy replaces
 * them later). A pasted key is written to a 0600 temp file removed on exit.
 */
function buildCommand(profile, tempKeyDir) {
  const proto = String(profile.protocol || 'ssh').toLowerCase();
  // cloudflaredPath was found on the computer the profile was saved on (e.g. a
  // Mac's /opt/homebrew/bin); dropping it makes the ProxyCommand use this
  // server's PATH — and keeps a stored path from naming what runs here.
  const p = { ...profile, portForwards: [], cloudflaredPath: null };
  if (proto === 'ssh') {
    const cleanup = [];
    if (p.pemText && !p.pemFile) {
      const file = path.join(tempKeyDir, `key-${crypto.randomBytes(8).toString('hex')}`);
      fs.writeFileSync(file, p.pemText.endsWith('\n') ? p.pemText : `${p.pemText}\n`, { mode: 0o600 });
      p.pemFile = file;
      cleanup.push(file);
    }
    const cmd = ssh.buildSSHCommand(p);
    return { ...cmd, _cleanupFiles: [...(cmd._cleanupFiles || []), ...cleanup] };
  }
  if (proto === 'telnet') return ssh.buildTelnetCommand(p);
  throw new Error(`${proto} connections are not available in the web client yet.`);
}

function sendFile(res, file) {
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404).end('not found'); return; }
    // no-cache: without it Cloudflare stamps a 4-hour browser cache on these and
    // a redeploy does not reach anyone until it expires.
    res.writeHead(200, {
      'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-cache',
    }).end(buf);
  });
}

function indexHtml() {
  const html = fs.readFileSync(path.join(RENDERER, 'index.html'), 'utf8');
  const marker = '<script src="js/app.js"></script>';
  if (!html.includes(marker)) throw new Error('index.html no longer loads js/app.js the expected way');
  // A per-start version on every URL the page names (each renderer script, the
  // shim, the css), so copies a browser already cached (before no-cache was
  // sent) are bypassed after every restart. All js/ scripts, not a list: a new
  // one must never be left on an old cached copy.
  const v = Date.now().toString(36);
  return html
    .replace(marker, `<script src="web-preload.js"></script>\n  ${marker}`)
    .replace(/<script src="((?:js\/)?[\w./-]+\.js)"><\/script>/g, (_, src) => `<script src="${src}?v=${v}"></script>`)
    .replace('href="css/style.css"', `href="css/style.css?v=${v}"`);
}

/**
 * @param {{identify: (req) => Promise<{ok, email?, reason?}>, onSocket: (req, socket, head, email) => void}} deps
 */
function createWebServer({ identify, onSocket }) {
  let page = null;
  const server = http.createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    const who = await identify(req).catch((e) => ({ ok: false, reason: e.message }));
    if (!who.ok) {
      res.writeHead(403, { 'content-type': 'text/plain; charset=utf-8' })
        .end(`Not signed in through Cloudflare Access (${who.reason}).`);
      return;
    }
    if (req.method !== 'GET') { res.writeHead(405).end(); return; }
    const target = staticFile(req.url);
    if (!target) { res.writeHead(404).end('not found'); return; }
    if (target.index) {
      page = page || indexHtml();
      res.writeHead(200, { 'content-type': TYPES['.html'], 'cache-control': 'no-store' }).end(page);
      return;
    }
    sendFile(res, target);
  });

  server.on('upgrade', async (req, socket, head) => {
    const who = await identify(req).catch((e) => ({ ok: false, reason: e.message }));
    const url = String(req.url).split('?')[0];
    let sameOrigin = false;
    try { sameOrigin = new URL(req.headers.origin).host === req.headers.host; } catch { sameOrigin = false; }
    if (!who.ok || url !== '/ws' || !sameOrigin) {
      socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
      socket.destroy();
      return;
    }
    onSocket(req, socket, head, who.email);
  });
  return server;
}

/**
 * The MCP endpoint's Access check (mcp.<domain>, its own Access application and
 * audience tag), when CF_ACCESS_AUD_MCP is set; null turns the endpoint off.
 * Service tokens are allowed (service-tokens.json links them to people).
 */
function mcpIdentify({ team, createKeySource, identify, log }) {
  const aud = process.env.CF_ACCESS_AUD_MCP;
  if (!aud) { log('[mcp] CF_ACCESS_AUD_MCP not set: MCP endpoint off'); return null; }
  const auth = { keySource: createKeySource(team), aud, issuer: `https://${team}`, allowService: true };
  return (req) => identify(req, auth);
}

/**
 * Listen the hub's MCP endpoint (hub-agent.js routes each tool call to a lab),
 * if it is on. It shares the terminal sessions and per-person stores with the
 * web client. MCP_PORT defaults to 8787.
 */
function startMcp(hub, { host, log }) {
  if (!hub.mcp) return;
  const port = Number(process.env.MCP_PORT || 8787);
  hub.mcp.listen(port, host, () => log(`[mcp] listening on http://${host}:${port}`));
}

/** The serialport native module, or null (serial off) when it is missing. */
function loadSerialPort() {
  try { return require('serialport').SerialPort; } catch (e) { log(`[serial] off: ${e.message}`); return null; }
}

/**
 * Config (environment), beyond the header's: ADMIN_EMAILS (hub admins), LAB_NAME
 * (the hub's own lab), MCP_PORT, CF_ACCESS_AUD_MCP, and LABS_PORT (default 8788):
 * where lab agents dial in. The labs endpoint binds HOST only (loopback by
 * default): its rate limit trusts cf-connecting-ip, so only cloudflared may reach it.
 */
function main() {
  const team = process.env.CF_ACCESS_TEAM;
  const aud = process.env.CF_ACCESS_AUD;
  if (!team || !aud) {
    log('CF_ACCESS_TEAM and CF_ACCESS_AUD must be set (see the header of src/web/server.js).');
    process.exit(2);
  }
  const { createKeySource, identify } = require('./access-auth');
  const { buildHub } = require('./hub');
  const auth = { keySource: createKeySource(team), aud, issuer: `https://${team}` };
  const hub = buildHub({
    dataDir: process.env.DATA_DIR || path.join(os.homedir(), '.prateek-term-web'),
    env: process.env,
    spawn: require('node-pty').spawn,
    platform: require('../main/platform'),
    log,
    SerialPort: loadSerialPort(),
    identify: (req) => identify(req, auth),
    mcpIdentify: mcpIdentify({ team, createKeySource, identify, log }),
  });

  const host = process.env.HOST || '127.0.0.1';
  const port = Number(process.env.PORT || 8790);
  const labsPort = Number(process.env.LABS_PORT || 8788);
  hub.web.listen(port, host, () => log(`[web] listening on http://${host}:${port} (team ${team})`));
  hub.labsServer.listen(labsPort, host, () => log(`[labs] lab agents dial in on http://${host}:${labsPort}`));
  startMcp(hub, { host, log });
  const stop = () => {
    hub.close().finally(() => process.exit(0));
    setTimeout(() => process.exit(0), 3000).unref();
  };
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
}

module.exports = { createWebServer, staticFile, buildCommand };

if (require.main === module) main();
