'use strict';
/**
 * Settings → AI / MCP says which server file AI clients launch, and whether it is this
 * build's.
 *
 * Answering that used to mean `ps` archaeology: seven server processes from three
 * clients were running, and the only way to tell old code from new was to correlate
 * start times with file mtimes by hand. The same question will be asked again by
 * anyone whose client "still behaves like the old version", so the app now answers it
 * where they will look.
 *
 * describeServer is behavioural (real temp files). The wiring — status IPC, the HTML
 * element, the renderer line — lives in files that need electron or a DOM, so it is
 * read as text; without that, a perfect describeServer could be computed and never shown.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { fileVersion, describeServer } = require('../../src/main/mcp-deploy');

const ROOT = path.join(__dirname, '../..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

describe('describeServer', () => {
  let dir, src, dest;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mterm-info-'));
    src = path.join(dir, 'bundled.js');
    dest = path.join(dir, 'deployed.js');
  });
  afterEach(() => { try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* gone */ } });

  test('matching copy: reports current, with the version and the path', () => {
    fs.writeFileSync(src, 'same'); fs.writeFileSync(dest, 'same');
    const r = describeServer({ src, dest });
    expect(r.state).toBe('current');
    expect(r.version).toBe(fileVersion(dest));
    expect(r.bundledVersion).toBe(fileVersion(src));
    expect(r.path).toBe(dest);
    expect(r.summary).toContain(r.version);
    expect(r.summary).toContain('matches this build');
  });

  test('differing copy: says so, and names BOTH versions so they can be compared', () => {
    fs.writeFileSync(src, 'new'); fs.writeFileSync(dest, 'old');
    const r = describeServer({ src, dest });
    expect(r.state).toBe('differs');
    expect(r.version).not.toBe(r.bundledVersion);
    expect(r.summary).toContain(r.version);
    expect(r.summary).toContain(r.bundledVersion);
    expect(r.summary).toMatch(/differs from this build/);
    expect(r.summary).toMatch(/relaunch/i);          // and what to do about it
    expect(r.summary).toContain('debug.log');        // and where to look if relaunching does not fix it
  });

  test('no deployed copy: says it is not set up, and does not invent a version', () => {
    fs.writeFileSync(src, 'x');
    const r = describeServer({ src, dest });
    expect(r.state).toBe('not-registered');
    expect(r.version).toBeNull();
    expect(r.summary).toMatch(/not set up/);
    expect(r.summary).toContain('Register');
    expect(fs.existsSync(dest)).toBe(false);          // describing must never create it
  });

  test('dev build (bundled and deployed are the same file) is called out, not "matches"', () => {
    fs.writeFileSync(dest, 'tree');
    const r = describeServer({ src: dest, dest });
    expect(r.state).toBe('dev');
    expect(r.summary).toMatch(/source tree/);
    expect(r.summary).not.toMatch(/matches this build/);
  });

  test('an unreadable file is reported as such and never throws', () => {
    fs.writeFileSync(src, 'x');
    fs.mkdirSync(dest);                               // exists, but reading it fails
    let r;
    expect(() => { r = describeServer({ src, dest }); }).not.toThrow();
    expect(r.state).toBe('unreadable');
    expect(r.summary).toMatch(/could not be read/);
  });

  test('a path under the home directory is shown with ~, the raw path is kept', () => {
    const inHome = path.join(os.homedir(), '.prateek-term-test-nonexistent', 'server.js');
    const r = describeServer({ src, dest: inHome });
    expect(r.path).toBe(inHome);
    expect(r.summary).toContain('~/.prateek-term-test-nonexistent/server.js');
    expect(r.summary).not.toContain(os.homedir());
  });

  test('describing leaves both files untouched', () => {
    fs.writeFileSync(src, 'new'); fs.writeFileSync(dest, 'old');
    const old = new Date('2020-01-01T00:00:00Z');
    fs.utimesSync(dest, old, old);
    describeServer({ src, dest });
    expect(fs.readFileSync(dest, 'utf8')).toBe('old');
    expect(fs.statSync(dest).mtimeMs).toBe(old.getTime());
  });
});

describe('the answer reaches the Settings panel', () => {
  test('mcp:status returns it, computed from the same two paths the launch refresh uses', () => {
    const main = read('src/main/main.js');
    const h = /ipcMain\.handle\('mcp:status'[\s\S]*?\n\}\)\);/.exec(main);
    expect(h).not.toBeNull();
    expect(h[0]).toMatch(/server:\s+mcpDeploy\.describeServer\(\{\s*src:\s*bundledMcpServerPath\(\),\s*dest:\s*mcpServerPath\(\)\s*\}\)/);
    // The pre-existing fields must survive: the badge still reads them.
    expect(h[0]).toContain('running: bridge.isRunning()');
    expect(h[0]).toContain('port:    bridge.getPort()');
  });

  test('the settings panel has an element for it', () => {
    const html = read('src/renderer/index.html');
    expect(html).toMatch(/id="mcp-server-info"/);
    // It belongs with the MCP bridge controls, not elsewhere in the dialog.
    const at = html.indexOf('id="mcp-server-info"');
    expect(at).toBeGreaterThan(html.indexOf('id="mcp-status-badge"'));
    expect(at).toBeLessThan(html.indexOf('AI Client Registration'));
  });

  test('the renderer shows the summary, and shows it even when the bridge is disabled', () => {
    const js = read('src/renderer/js/app.js');
    const fn = /async function updateMcpServerInfo\(\) \{[\s\S]*?\n\}/.exec(js);
    expect(fn).not.toBeNull();
    expect(fn[0]).toContain("getElementById('mcp-server-info')");
    expect(fn[0]).toContain('status.server.summary');

    // updateMcpStatusBadge returns early when MCP is disabled; the info describes a file
    // on disk and must be requested before that return.
    const badge = /async function updateMcpStatusBadge\(enabled\) \{[\s\S]*?\n\}/.exec(js);
    expect(badge).not.toBeNull();
    const call = badge[0].indexOf('updateMcpServerInfo()');
    expect(call).toBeGreaterThan(-1);
    expect(call).toBeLessThan(badge[0].indexOf('if (!enabled)'));
  });

  test('a failed status call blanks the line rather than throwing in the settings dialog', () => {
    const js = read('src/renderer/js/app.js');
    const fn = /async function updateMcpServerInfo\(\) \{[\s\S]*?\n\}/.exec(js)[0];
    expect(fn).toMatch(/catch\s*\{[\s\S]*textContent = ''/);
  });

  test('it uses the shared mono font token, not a hardcoded stack', () => {
    const css = read('src/renderer/css/style.css');
    const rule = /\.mcp-server-info \{[\s\S]*?\n\}/.exec(css);
    expect(rule).not.toBeNull();
    expect(rule[0]).toContain('var(--font-mono)');
  });

  test('long text wraps at spaces, not mid-word', () => {
    // Found by looking at a screenshot of the real panel: word-break: break-all rendered
    // "matches this build" as "matches this bui / ld". No behavioural test can see that.
    const css = read('src/renderer/css/style.css');
    const rule = /\.mcp-server-info \{[\s\S]*?\n\}/.exec(css)[0];
    expect(rule).not.toMatch(/word-break:\s*break-all/);
    expect(rule).toMatch(/overflow-wrap:\s*anywhere/);
  });
});
