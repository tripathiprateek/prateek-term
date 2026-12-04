'use strict';
/**
 * src/web/server.js run as the real entry point (a child process): it refuses
 * to start without its Cloudflare Access configuration, and the MCP endpoint is
 * off unless CF_ACCESS_AUD_MCP names its own Access application. Nothing here
 * touches the network: the Access keys are only fetched on the first request.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, spawnSync } = require('child_process');

const SERVER = path.join(__dirname, '..', '..', 'src', 'web', 'server.js');

/** The environment without any Access / port settings this machine may carry. */
function cleanEnv(over = {}) {
  const env = { ...process.env };
  for (const k of ['CF_ACCESS_TEAM', 'CF_ACCESS_AUD', 'CF_ACCESS_AUD_MCP', 'PORT', 'HOST', 'LABS_PORT', 'MCP_PORT', 'ADMIN_EMAILS', 'LAB_NAME']) delete env[k];
  return { ...env, ...over };
}

let dataDir;
beforeEach(() => { dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'web-main-')); });
afterEach(() => fs.rmSync(dataDir, { recursive: true, force: true }));

describe('required configuration', () => {
  test.each([
    ['neither is set', {}],
    ['only CF_ACCESS_TEAM is set', { CF_ACCESS_TEAM: 'team.example.com' }],
    ['only CF_ACCESS_AUD is set', { CF_ACCESS_AUD: 'aud-tag' }],
  ])('exits 2 with a clear message when %s', (_, over) => {
    const r = spawnSync(process.execPath, [SERVER], { encoding: 'utf8', timeout: 20000, env: cleanEnv({ DATA_DIR: dataDir, ...over }) });
    expect(r.status).toBe(2);
    expect(r.stderr).toMatch(/CF_ACCESS_TEAM and CF_ACCESS_AUD must be set/);
  });
});

/**
 * Start the server on ephemeral ports, collect stderr until `until` matches,
 * then stop it. Resolves the stderr text.
 */
function runUntil(env, until, timeoutMs = 15000) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [SERVER], { env, stdio: ['ignore', 'ignore', 'pipe'] });
    let err = '';
    const timer = setTimeout(() => { child.kill(); reject(new Error(`timed out; stderr so far:\n${err}`)); }, timeoutMs);
    child.stderr.on('data', (c) => {
      err += c;
      if (until.test(err)) { clearTimeout(timer); child.kill(); }
    });
    child.on('exit', () => { clearTimeout(timer); resolve(err); });
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
  });
}

// main() needs node-pty; where its native build is not loadable under plain
// Node (e.g. built only for Electron), these cannot start the server.
let ptyLoads = true;
try { require('node-pty'); } catch { ptyLoads = false; }
const withPty = ptyLoads ? test : test.skip;

describe('the MCP endpoint (mcpIdentify)', () => {
  const base = () => cleanEnv({
    DATA_DIR: dataDir, CF_ACCESS_TEAM: 'team.example.com', CF_ACCESS_AUD: 'aud-tag',
    HOST: '127.0.0.1', PORT: '0', LABS_PORT: '0', MCP_PORT: '0',
  });

  withPty('is off (mcpIdentify null) when CF_ACCESS_AUD_MCP is unset: nothing listens for MCP', async () => {
    const err = await runUntil(base(), /\[labs\] lab agents dial in/);
    expect(err).toMatch(/\[mcp\] CF_ACCESS_AUD_MCP not set: MCP endpoint off/);
    expect(err).toMatch(/\[web\] listening on http:\/\/127\.0\.0\.1:0/);
    expect(err).not.toMatch(/\[mcp\] listening/);
  }, 20000);

  withPty('is on when CF_ACCESS_AUD_MCP is set', async () => {
    const err = await runUntil({ ...base(), CF_ACCESS_AUD_MCP: 'mcp-aud-tag' }, /\[mcp\] listening/);
    expect(err).not.toMatch(/MCP endpoint off/);
    expect(err).toMatch(/\[mcp\] listening on http:\/\/127\.0\.0\.1:0/);
  }, 20000);
});
