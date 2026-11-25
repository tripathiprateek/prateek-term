'use strict';
/**
 * The MCP server has a version, the app can compare it, and acts on the result.
 *
 * Before this, `~/.prateek-term/mcp/server.js` was written only by the Register
 * button, so a new build left every registered client on the previous server. The
 * server also advertised a hardcoded "1.0.0" forever, and the app's own semver did
 * not move across three server fixes in one day — so nothing could tell old server
 * code from new. Diagnosing the "Session not found" report meant `ps` archaeology to
 * find which of seven running processes predated the fix.
 *
 * "Same version" is "same bytes": a content hash needs no bump to remember and
 * changes exactly when the code does.
 *
 * Three layers, because each can fail independently:
 *   1. refreshDeployedServer — behavioural, against real temp files.
 *   2. The real server.js, spawned over stdio, advertises the hash the app computes.
 *      This is the cross-file contract: server.js is deployed alone and cannot
 *      require the module that defines the hash, so the two formulas are separate
 *      code that must agree.
 *   3. main.js actually calls it at launch (it needs electron, so it is read as text).
 */

const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { fileVersion, refreshDeployedServer } = require('../../src/main/mcp-deploy');

const REPO = path.join(__dirname, '../..');
const SERVER_SRC = path.join(REPO, 'src/mcp/server.js');
const MAIN_SRC = path.join(REPO, 'src/main/main.js');

function tmpDir() { return fs.mkdtempSync(path.join(os.tmpdir(), 'mterm-deploy-')); }
function rmDir(d) { try { fs.rmSync(d, { recursive: true, force: true }); } catch { /* gone */ } }

describe('fileVersion', () => {
  let dir;
  beforeEach(() => { dir = tmpDir(); });
  afterEach(() => rmDir(dir));

  test('is 12 hex characters', () => {
    const f = path.join(dir, 'a.js'); fs.writeFileSync(f, 'one');
    expect(fileVersion(f)).toMatch(/^[0-9a-f]{12}$/);
  });

  test('is stable for identical content, whatever the path or mtime', () => {
    const a = path.join(dir, 'a.js'); const b = path.join(dir, 'b.js');
    fs.writeFileSync(a, 'same bytes'); fs.writeFileSync(b, 'same bytes');
    fs.utimesSync(b, new Date(0), new Date(0));
    expect(fileVersion(a)).toBe(fileVersion(b));
  });

  test('changes when a single byte changes', () => {
    const a = path.join(dir, 'a.js'); const b = path.join(dir, 'b.js');
    fs.writeFileSync(a, 'abcdef'); fs.writeFileSync(b, 'abcdeg');
    expect(fileVersion(a)).not.toBe(fileVersion(b));
  });
});

describe('refreshDeployedServer', () => {
  let dir, src, dest;
  beforeEach(() => {
    dir = tmpDir();
    src = path.join(dir, 'bundled.js');
    dest = path.join(dir, 'deployed.js');
  });
  afterEach(() => { jest.restoreAllMocks(); rmDir(dir); });

  const leftovers = () => fs.readdirSync(dir).filter((n) => n.endsWith('.tmp'));

  test('replaces a deployed copy that differs, and reports both versions', () => {
    fs.writeFileSync(src, 'new server');
    fs.writeFileSync(dest, 'old server');
    const before = fileVersion(dest);          // what was deployed, read before the swap
    const r = refreshDeployedServer({ src, dest });

    expect(r.action).toBe('refreshed');
    expect(r.from).toBe(before);               // the report names what it replaced
    expect(fs.readFileSync(dest, 'utf8')).toBe('new server');
    expect(fileVersion(dest)).toBe(fileVersion(src));
    expect(r.to).toBe(fileVersion(src));
    expect(r.from).not.toBe(r.to);
    expect(leftovers()).toEqual([]);
  });

  test('does not create a deployed copy for someone who never registered', () => {
    fs.writeFileSync(src, 'new server');
    const r = refreshDeployedServer({ src, dest });
    expect(r).toEqual({ action: 'skipped', reason: 'not registered' });
    expect(fs.existsSync(dest)).toBe(false);
  });

  test('leaves an identical copy untouched — no write, so no needless server bounce', () => {
    fs.writeFileSync(src, 'same'); fs.writeFileSync(dest, 'same');
    const old = new Date('2020-01-01T00:00:00Z');
    fs.utimesSync(dest, old, old);

    const r = refreshDeployedServer({ src, dest });
    expect(r.action).toBe('current');
    // A running server exits when this mtime moves, so an unchanged file must not move it.
    expect(fs.statSync(dest).mtimeMs).toBe(old.getTime());
  });

  test('skips cleanly when the bundled copy is missing', () => {
    fs.writeFileSync(dest, 'old');
    expect(refreshDeployedServer({ src, dest })).toEqual({ action: 'skipped', reason: 'bundled copy missing' });
    expect(fs.readFileSync(dest, 'utf8')).toBe('old');
  });

  test('never throws, because it runs during app launch', () => {
    fs.writeFileSync(src, 'new');
    fs.mkdirSync(dest);                    // exists, but reading it fails
    let r;
    expect(() => { r = refreshDeployedServer({ src, dest }); }).not.toThrow();
    expect(r.action).toBe('failed');
    expect(typeof r.error).toBe('string');
  });

  test('is atomic: a failed swap leaves the old file intact and no temp behind', () => {
    fs.writeFileSync(src, 'new server'); fs.writeFileSync(dest, 'old server');
    jest.spyOn(fs, 'renameSync').mockImplementation(() => { throw new Error('disk said no'); });

    const r = refreshDeployedServer({ src, dest });
    expect(r.action).toBe('failed');
    // A direct copy would already have overwritten dest by the time rename failed.
    expect(fs.readFileSync(dest, 'utf8')).toBe('old server');
    expect(leftovers()).toEqual([]);
  });

  test('is idempotent: a second run finds nothing to do', () => {
    fs.writeFileSync(src, 'new'); fs.writeFileSync(dest, 'old');
    expect(refreshDeployedServer({ src, dest }).action).toBe('refreshed');
    expect(refreshDeployedServer({ src, dest }).action).toBe('current');
  });
});

describe('the real server advertises the version the app computes', () => {
  let dir, child;
  beforeEach(() => { dir = tmpDir(); });
  afterEach(() => {
    if (child) { try { child.stdin.end(); } catch { /* closed */ } try { child.kill('SIGKILL'); } catch { /* gone */ } child = null; }
    rmDir(dir);
  });

  /** Spawn server.js and return what it says in its initialize reply. */
  function initialize(file) {
    return new Promise((resolve, reject) => {
      child = spawn(process.execPath, [file], {
        stdio: ['pipe', 'pipe', 'pipe'],
        env: { ...process.env, NODE_PATH: path.join(REPO, 'node_modules') },
      });
      let buf = ''; let err = '';
      const timer = setTimeout(() => reject(new Error(`no initialize reply — stderr: ${err.slice(-300)}`)), 10000);
      child.stderr.on('data', (d) => { err += d; });
      child.stdout.on('data', (c) => {
        buf += c;
        const i = buf.indexOf('\n');
        if (i === -1) return;
        clearTimeout(timer);
        try { resolve({ reply: JSON.parse(buf.slice(0, i)), stderr: () => err }); } catch (e) { reject(e); }
      });
      child.stdin.write(`${JSON.stringify({
        jsonrpc: '2.0', id: 1, method: 'initialize',
        params: { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'version-test', version: '1' } },
      })}\n`);
    });
  }

  test('serverInfo.version equals the hash of the file it was started from', async () => {
    const copy = path.join(dir, 'server.js');
    fs.copyFileSync(SERVER_SRC, copy);

    const { reply } = await initialize(copy);
    // The cross-file contract: two separate implementations of the formula must agree.
    expect(reply.result.serverInfo.version).toBe(fileVersion(copy));
    expect(reply.result.serverInfo.version).toMatch(/^[0-9a-f]{12}$/);
  }, 30000);

  test('is no longer the hardcoded 1.0.0 that could never tell old from new', async () => {
    const copy = path.join(dir, 'server.js');
    fs.copyFileSync(SERVER_SRC, copy);
    const { reply } = await initialize(copy);
    expect(reply.result.serverInfo.version).not.toBe('1.0.0');
  }, 30000);

  test('differs between two builds of the file, so old code is distinguishable', async () => {
    const a = path.join(dir, 'a.js'); const b = path.join(dir, 'b.js');
    fs.copyFileSync(SERVER_SRC, a);
    fs.writeFileSync(b, `${fs.readFileSync(SERVER_SRC, 'utf8')}\n// a later build\n`);

    const first = (await initialize(a)).reply.result.serverInfo.version;
    child.kill('SIGKILL');
    const second = (await initialize(b)).reply.result.serverInfo.version;
    expect(first).not.toBe(second);
  }, 30000);

  test('names its version on stderr at startup, where an operator can see it', async () => {
    const copy = path.join(dir, 'server.js');
    fs.copyFileSync(SERVER_SRC, copy);
    const { stderr } = await initialize(copy);
    await new Promise((r) => setTimeout(r, 200));
    expect(stderr()).toContain(`ready (version ${fileVersion(copy)})`);
  }, 30000);
});

describe('Prateek-Term compares and refreshes at launch', () => {
  // main.js requires electron, so it cannot be loaded here. Without this contract the
  // module above could be perfect and never called — the gap an earlier mutation
  // (removing a main.js wire-up) slipped through.
  const main = fs.readFileSync(MAIN_SRC, 'utf8');

  test('main.js loads the module and calls it with the bundled and deployed paths', () => {
    expect(main).toContain("require('./mcp-deploy')");
    expect(main).toContain('mcpDeploy.refreshDeployedServer(');
    expect(main).toMatch(/src:\s+bundledMcpServerPath\(\)/);
    expect(main).toMatch(/dest:\s+mcpServerPath\(\)/);
    // The helper must point at the UNPACKED copy: an external Node cannot run a script from inside the asar.
    const helper = /function bundledMcpServerPath\(\) \{[\s\S]*?\n\}/.exec(main);
    expect(helper).not.toBeNull();
    expect(helper[0]).toContain("'app.asar.unpacked'");
  });

  test('only a packaged build refreshes — dev runs server.js straight from the tree', () => {
    const at = main.indexOf('mcpDeploy.refreshDeployedServer(');
    const guard = main.lastIndexOf('if (app.isPackaged)', at);
    expect(guard).toBeGreaterThan(-1);
    expect(at - guard).toBeLessThan(200);
  });

  test('the refresh runs before the bridge starts, and its result is logged', () => {
    const refresh = main.indexOf('mcpDeploy.refreshDeployedServer(');
    const start = main.indexOf('startBridgeIfEnabled();', refresh);
    expect(refresh).toBeGreaterThan(-1);
    expect(start).toBeGreaterThan(refresh);
    expect(main).toContain('[MCP] server copy:');
  });

  test('mcp:register still copies unconditionally — registering must always work', () => {
    expect(main).toMatch(/fs\.copyFileSync\(srcServer, destServer\)/);
  });
});
