/**
 * Prateek-Term — macOS Terminal Emulator & SSH Connection Manager
 *
 * Copyright (c) 2026 Prateek Tripathi
 * Contact  : tripathiprateek@gmail.com
 * License  : Polyform Noncommercial License 1.0.0
 *            Personal/non-commercial use only.
 *            Attribution required in About screen for any derivative work.
 *            Commercial use requires prior written permission from the author.
 *
 * See LICENSE file in the project root for full license terms.
 */

const { app, BrowserWindow, ipcMain, dialog, Menu, shell } = require('electron');
const path = require('path');
const crypto = require('crypto');
const pty = require('node-pty');
const fs = require('fs');
const os = require('os');
const { exec, spawn } = require('child_process');

// MCP HTTP bridge — exposes running sessions to AI clients via localhost
const bridge = require('./http-bridge');
const mcpDeploy = require('./mcp-deploy');

// Pure utility functions — kept in a separate module so they can be unit-tested
// without requiring Electron.
const {
  isSshpassAvailable,
  wrapWithSshpass,
  wrapWithAskpass,
  buildCommonSSHFlags,
  buildSSHCommand,
  buildSFTPCommand,
  buildSCPCommand,
  buildTelnetCommand,
  buildFTPCommand,
  parseSSHConfig,
  profilesToSSHConfig,
  findCloudflared,
  buildCloudflareProxyFlags,
  buildJumpHostProxyCommand,
  buildIncludePacUrl,
  cloudflareTokenStatus,
  cloudflareErrorHint,
  sshErrorHint,
  buildPasswordQueue,
  answerPasswordPrompt,
} = require('./ssh-utils');

// Per-OS resolvers (shell, browser/binary discovery, config paths, agent socket).
const platform = require('./platform');
const { redactSecrets } = require('./redact');
const { isSafeExternalUrl } = require('./external-links');
const browsers = require('./browsers');
const { checkDependencies } = require('./dependencies');
const { createHandoff } = require('./pty-handoff');
const { createExitTracker } = require('./pty-exit-tracker');
const { runHealthChecks } = require('./health-checks');

// Every PTY is spawned through here so quit can wait for its exit event. An
// exit that lands after Node's environment is freed aborts the app (SIGABRT);
// see pty-exit-tracker.js.
const exitTracker = createExitTracker();
const spawnTracked = (...args) => exitTracker.track(pty.spawn(...args));

// Startup self-check: which external CLI tools are present and new enough, plus
// environment problems that silently break SSH (wedged ssh-agent, ~/.ssh
// permissions). The renderer highlights anything actionable.
// Shells available for the "Default shell" setting, plus the one the app would
// pick on its own so the UI can label the "System default" option.
ipcMain.handle('shells:list', () => ({
  shells: platform.listShells(),
  detected: findShell(),
}));

ipcMain.handle('deps:check', async () => {
  // Pass the user's actual setup so the banner only flags tools something is
  // configured to use — no telnet warning without a telnet profile, etc.
  let ctx = {};
  try {
    ctx = { profiles: loadProfiles(), mcpEnabled: loadSettings().mcpEnabled !== false };
  } catch { ctx = {}; }   // unreadable profiles → report everything, hide nothing
  return {
    dependencies: checkDependencies(platform.whichBin, undefined, ctx),
    issues: await runHealthChecks(),
  };
});

function getBuildNumber() {
  try {
    const p = app.isPackaged
      ? path.join(process.resourcesPath, '.build-number')
      : path.join(__dirname, '../../.build-number');
    return fs.readFileSync(p, 'utf8').trim();
  } catch { return '0'; }
}

// ── Version info & auto-update ────────────────────────────────────────────

/**
 * Returns the current version, build number, and channel label.
 * Channel: Stable | Release Candidate | Beta | Pre-release | Local Dev
 */
function getVersionInfo() {
  const version  = app.getVersion();
  const buildNum = getBuildNumber();
  let channel = 'Stable';
  if (!buildNum || buildNum === '0') {
    channel = 'Local Dev';
  } else if (/-rc\.\d+/i.test(version)) {
    channel = 'Release Candidate';
  } else if (/-beta\.\d+/i.test(version)) {
    channel = 'Beta';
  } else if (/-/.test(version)) {
    channel = 'Pre-release';
  }
  return {
    version,
    buildNum: buildNum || 'dev',
    channel,
    updateChannel: resolveChannel(loadSettings().updateChannel, version),
  };
}

// Full SemVer precedence incl. pre-release ordering, plus channel selection.
// Kept in its own module so it is unit-testable — main.js requires electron and
// cannot be loaded under Jest, which is how the old comparator's bug survived.
const { isVersionNewer, resolveChannel, pickCandidate } = require('./version');

const RELEASES_API = 'https://api.github.com/repos/tripathiprateek/prateek-term/releases';
const UPDATE_CHECK_INTERVAL = 6 * 60 * 60 * 1000; // 6 hours

/**
 * Fetch the latest GitHub release and notify the renderer if a newer version
 * is available. The channel comes from settings (updateChannel), or from
 * opts.channel when a caller wants to override it for one check.
 */
async function checkForUpdates(opts = {}) {
  const localVersion = app.getVersion();
  const channel = resolveChannel(
    opts.channel !== undefined ? opts.channel : loadSettings().updateChannel,
    localVersion,
  );
  dbgLog(`[update] checking releases channel=${channel}`);
  try {
    const res = await fetch(`${RELEASES_API}?per_page=10`, {
      headers: { 'User-Agent': 'prateek-term', Accept: 'application/vnd.github.v3+json' },
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) {
      dbgLog(`[update] GitHub API returned ${res.status}`);
      return null;
    }
    const releases = await res.json();
    if (!Array.isArray(releases)) return null;

    // Newest by SemVer, not by creation date: the API is date-ordered, so a
    // 1.4.1 hotfix published after 1.5.0 would otherwise be offered as an
    // "update" to everyone — a downgrade.
    const candidate = pickCandidate(releases, channel);
    if (!candidate) {
      dbgLog('[update] no suitable release found');
      return null;
    }

    const remoteVersion = (candidate.tag_name || '').replace(/^v/, '');
    dbgLog(`[update] local=${localVersion} remote=${remoteVersion} prerelease=${candidate.prerelease}`);
    if (remoteVersion && isVersionNewer(remoteVersion, localVersion)) {
      dbgLog(`[update] update available: ${localVersion} → ${remoteVersion}`);
      const payload = {
        version:    remoteVersion,
        url:        candidate.html_url,
        prerelease: candidate.prerelease,
        channel,
      };
      // Notify all open windows
      BrowserWindow.getAllWindows().forEach(win => {
        win.webContents.send('update:available', payload);
      });
      return payload;
    }
    dbgLog('[update] already up to date');
    return null;
  } catch (e) {
    dbgLog(`[update] check failed: ${e.message}`);
    return null; // network errors are always silent
  }
}

const { SerialPort } = require('serialport');

// ── Default Terminal Native Addon (optional — built separately) ───────────
let defaultTerminalAddon = null;
try {
  defaultTerminalAddon = require('../native/index.js');
  dbgLog('[default-terminal] native addon loaded');
} catch (e) {
  dbgLog(`[default-terminal] native addon not available: ${e.message}`);
}

// Multiple instances are allowed — each window is independent.
// URL scheme (prateekterm://) is handled via app.on('open-url') on macOS.

// ===== URL Scheme: prateekterm:// =====

if (process.defaultApp) {
  app.setAsDefaultProtocolClient('prateekterm', process.execPath, [path.resolve(process.argv[1])]);
} else {
  app.setAsDefaultProtocolClient('prateekterm');
}

// On Windows/Linux a protocol link or "Open in Prateek-Term" context-menu entry
// launches a second process whose argv carries the URL/folder. Enforce a single
// instance there so that argv is forwarded to the already-running app via the
// 'second-instance' event. macOS intentionally allows multiple instances and
// delivers via open-url/open-file events instead, so we skip the lock there.
if (!platform.isMac()) {
  const gotInstanceLock = app.requestSingleInstanceLock();
  if (!gotInstanceLock) {
    app.quit();
  } else {
    app.on('second-instance', (_event, argv) => {
      handleArgv(argv);
      if (mainWindow) {
        if (mainWindow.isMinimized()) mainWindow.restore();
        mainWindow.show();
        mainWindow.focus();
      }
    });
  }
}

// Buffer URLs that arrive before the renderer is ready
let pendingFolderPaths = [];
let rendererReady = false;
// Per-window folder path queue keyed by webContents.id — used by
// target=window (new-window Services) so we don't deliver to the wrong window.
const pendingFolderPathsByWc = new Map();

function flushPendingFolderPaths() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const paths = pendingFolderPaths.splice(0);
  dbgLog(`flushPendingFolderPaths: ${paths.length} paths`);
  paths.forEach((p) => {
    mainWindow.show();
    mainWindow.focus();
    mainWindow.webContents.send('open-folder', p);
    dbgLog(`flushed open-folder: ${p}`);
  });
}

const DEBUG_LOG_PATH = path.join(app.getPath('userData'), 'debug.log');
// ---------------------------------------------------------------------------
// Debug log rotation
//
// Defaults (overridden by user settings):
//   logRotateSizeMB  50   — rotate when file exceeds this many MB
//   logRotateAgeDays 30   — rotate when file is older than this many days
//   logRotateMaxFiles 5   — keep this many numbered archives
//
// Archive naming: debug.log.1 (newest) … debug.log.N (oldest)
// ---------------------------------------------------------------------------

const LOG_ROTATE_DEFAULTS = {
  logRotateSizeMB:   50,
  logRotateAgeDays:  30,
  logRotateMaxFiles: 5,
};

/**
 * Shift existing archives up by one index, removing the oldest if maxFiles is
 * reached, then rename the current log to .1.
 */
function rotateDebugLog() {
  try {
    if (!fs.existsSync(DEBUG_LOG_PATH)) return;
    const s = loadSettings();
    const maxFiles = Math.max(1, parseInt(s.logRotateMaxFiles ?? LOG_ROTATE_DEFAULTS.logRotateMaxFiles, 10));

    // Shift: debug.log.N-1 → debug.log.N … debug.log.1 → debug.log.2
    for (let i = maxFiles - 1; i >= 1; i--) {
      const from = `${DEBUG_LOG_PATH}.${i}`;
      const to   = `${DEBUG_LOG_PATH}.${i + 1}`;
      if (fs.existsSync(from)) {
        if (i + 1 > maxFiles) {
          fs.unlinkSync(from); // drop oldest beyond limit
        } else {
          fs.renameSync(from, to);
        }
      }
    }
    // Current log → .1
    fs.renameSync(DEBUG_LOG_PATH, `${DEBUG_LOG_PATH}.1`);
  } catch { /* rotation errors are non-fatal */ }
}

/**
 * Check rotation triggers — call on every dbgLog write and on app start.
 * Returns true if rotation was performed.
 */
function maybeRotateDebugLog() {
  try {
    if (!fs.existsSync(DEBUG_LOG_PATH)) return false;
    const s    = loadSettings();
    const sizeMB  = parseFloat(s.logRotateSizeMB  ?? LOG_ROTATE_DEFAULTS.logRotateSizeMB);
    const ageDays = parseFloat(s.logRotateAgeDays ?? LOG_ROTATE_DEFAULTS.logRotateAgeDays);

    const stat = fs.statSync(DEBUG_LOG_PATH);

    const sizeTriggered = sizeMB  > 0 && stat.size >= sizeMB * 1024 * 1024;
    const ageMs         = ageDays > 0 ? ageDays * 24 * 60 * 60 * 1000 : Infinity;
    const ageTriggered  = ageDays > 0 && (Date.now() - stat.mtimeMs) >= ageMs;

    if (sizeTriggered || ageTriggered) {
      rotateDebugLog();
      return true;
    }
  } catch {}
  return false;
}

function dbgLog(msg) {
  try {
    const settings = loadSettings();
    if (!settings.debugLogging) return;
    maybeRotateDebugLog();
    // Several call sites log a full argv, and a password jump host carries its
    // secret inside it as `sshpass -p <password>`. Redact here, at the single
    // chokepoint, so no future log line can reintroduce the leak.
    const line = `${new Date().toISOString()} ${redactSecrets(msg)}\n`;
    fs.appendFileSync(DEBUG_LOG_PATH, line);
  } catch {}
}

function handlePrateekTermUrl(url) {
  dbgLog(`handlePrateekTermUrl: ${url}`);
  try {
    const parsed = new URL(url);
    if (parsed.hostname === 'open') {
      const folderPath = parsed.searchParams.get('path') || '';
      // target=window spawns a fresh window; default (or target=tab) reuses current.
      const target     = parsed.searchParams.get('target') || 'tab';
      dbgLog(`folderPath="${folderPath}" target=${target} rendererReady=${rendererReady} mainWindow=${!!mainWindow}`);
      if (!folderPath) return;

      if (target === 'window') {
        // New window: deliver path once its renderer signals ready (webContents.id queued)
        const win = createNewWindow({ secondary: true });
        pendingFolderPathsByWc.set(win.webContents.id, folderPath);
        dbgLog(`queued open-folder for new window wc=${win.webContents.id}`);
        return;
      }

      if (rendererReady && mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.show();
        mainWindow.focus();
        mainWindow.webContents.send('open-folder', folderPath);
        dbgLog('sent open-folder IPC');
      } else {
        pendingFolderPaths.push(folderPath);
        dbgLog('buffered path, waiting for renderer:ready');
      }
    }
  } catch (e) {
    dbgLog(`ERROR: ${e.message}`);
  }
}

// Windows/Linux: protocol links and "Open in Prateek-Term" launches arrive as
// argv (not as open-url/open-file events). Scan argv for a prateekterm:// URL
// first, then for an existing folder/file path, and route it.
function handleArgv(argv) {
  if (!Array.isArray(argv)) return;
  const rest = argv.slice(1);
  const url = rest.find((a) => typeof a === 'string' && a.startsWith('prateekterm://'));
  if (url) { handlePrateekTermUrl(url); return; }
  for (const arg of rest) {
    if (typeof arg !== 'string' || arg.startsWith('-')) continue;
    try {
      const st = fs.statSync(arg);
      const dir = st.isDirectory() ? arg : path.dirname(arg);
      if (rendererReady && mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.show();
        mainWindow.focus();
        mainWindow.webContents.send('open-folder', dir);
      } else {
        pendingFolderPaths.push(dir);
      }
      return;
    } catch { /* not a path */ }
  }
}

// macOS: URL opened while app is already running OR cold-launch
app.on('open-url', (event, url) => {
  event.preventDefault();
  handlePrateekTermUrl(url);
});

// macOS: folder/file opened via `open -b com.prateek.prateekterm <path>`
// Covers: Automator Quick Action, Finder "Open in Terminal" (default terminal),
// drag-onto-dock, `open -b com.prateek.prateekterm /some/folder`.
app.on('open-file', (event, filePath) => {
  event.preventDefault();
  if (!filePath) return;

  // Resolve to a directory — if a file was passed, use its parent folder.
  let resolvedPath = filePath;
  try {
    const stat = fs.statSync(filePath);
    if (!stat.isDirectory()) {
      resolvedPath = path.dirname(filePath);
      dbgLog(`[open-file] received file path, resolved to dir: ${resolvedPath}`);
    }
  } catch (e) {
    dbgLog(`[open-file] stat failed for "${filePath}": ${e.message}`);
  }

  dbgLog(`[open-file] filePath="${filePath}" resolved="${resolvedPath}" rendererReady=${rendererReady}`);

  if (rendererReady && mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.show();
    mainWindow.focus();
    mainWindow.webContents.send('open-folder', resolvedPath);
  } else {
    pendingFolderPaths.push(resolvedPath);
  }
});

// Auto-connect profiles queued for new windows (keyed by webContents id)
const pendingAutoConnect = new Map();

// Renderer signals it has finished init() and registered all IPC listeners
ipcMain.on('renderer:ready', (event) => {
  rendererReady = true;
  dbgLog('renderer:ready received');
  flushPendingFolderPaths();

  // If this webContents belongs to a tear-off window, send the profile now
  const profile = pendingAutoConnect.get(event.sender.id);
  if (profile) {
    pendingAutoConnect.delete(event.sender.id);
    event.sender.send('auto-connect', profile);
  }
});

// Open a new independent window, optionally auto-connecting to a profile
ipcMain.handle('window:open-new', (event, profile) => {
  dbgLog(`[window] open-new${profile ? ` profile="${profile.name}" protocol=${profile.protocol}` : ' (no profile)'}`);
  const win = createNewWindow({ secondary: true });
  if (profile) pendingAutoConnect.set(win.webContents.id, profile);
  return { success: true };
});

// ===== Finder Quick Action Auto-Install =====

function installQuickActionIfNeeded() {
  try {
    const servicesDir = path.join(os.homedir(), 'Library', 'Services');
    const dest = path.join(servicesDir, 'OpenInPrateekTerm.workflow');
    if (fs.existsSync(dest)) return;
    const src = path.join(
      process.resourcesPath || path.join(__dirname, '../../..'),
      'OpenInPrateekTerm.workflow'
    );
    if (!fs.existsSync(src)) return;
    if (!fs.existsSync(servicesDir)) fs.mkdirSync(servicesDir, { recursive: true });
    fs.cpSync(src, dest, { recursive: true });
    // Strip macOS quarantine flag so Finder runs the unsigned workflow
    // (quarantine travels from the DMG onto everything the app copies)
    exec(`xattr -rd com.apple.quarantine "${dest}"`, () => {});
    // Notify macOS to refresh the Services menu
    exec('/System/Library/CoreServices/pbs -update', () => {});
  } catch (e) {
    dbgLog('[quick-action] install skipped: ' + e.message);
  }
}

let mainWindow;
const terminals = new Map();
const terminalOwners = new Map(); // ptyId -> webContents
// Output held while a torn-off tab's PTY moves between windows. The old window
// drops the tab the moment the new one is requested, but the new window cannot
// adopt until its renderer has booted — 2.7s on a real tear-off. See pty-handoff.js.
const handoff = createHandoff();
// webContents objects cannot be read once their window has closed, so track the
// owning window's id separately — that is what close-cleanup matches against.
const terminalOwnerIds = new Map(); // ptyId -> webContents.id
let terminalIdCounter = 0;
const scpTransfers = new Map();
let scpTransferId = 0;
const serialConnections = new Map();

const SETTINGS_PATH = path.join(app.getPath('userData'), 'settings.json');

function loadSettings() {
  try {
    if (fs.existsSync(SETTINGS_PATH)) {
      return JSON.parse(fs.readFileSync(SETTINGS_PATH, 'utf-8'));
    }
  } catch (e) {
    dbgLog('[settings] load failed: ' + e.message);
  }
  return {};
}

function saveSettings(settings) {
  try {
    fs.writeFileSync(SETTINGS_PATH, JSON.stringify(settings, null, 2), 'utf-8');
  } catch (e) {
    dbgLog('[settings] save failed: ' + e.message);
  }
}

function getProfilesPath() {
  const settings = loadSettings();
  return settings.profilesPath || path.join(app.getPath('userData'), 'connection-profiles.json');
}

// Absolute path to the app icon PNG at runtime. Packaged builds read it from
// resources/ (bundled via extraResources); dev reads it from the source tree.
// build/ is NOT inside the asar, so the source path only works in dev.
function appIconPath() {
  return app.isPackaged
    ? path.join(process.resourcesPath, 'icon.png')
    : path.join(__dirname, '..', '..', 'build', 'icon.png');
}

// Creates a new independent app window (shared by initial launch, Cmd+N, dock menu, tear-off)
// opts.secondary: this is NOT the initial window (tear-off, Cmd+N, dock/menu
// New Window, prateekterm://…target=window). Secondary windows must NOT restore
// the saved session — otherwise a torn-off tab reopens the entire previous
// session on top of itself. Signalled to the renderer via ?secondary=1.
/**
 * Send every link in `win` to the OS default browser.
 *
 * Without this, xterm's link handler calls window.open and Electron opens a new
 * in-app BrowserWindow — a second browser with no URL bar, no extensions and no
 * saved logins. Every window gets this: one unrouted window reopens the hole.
 */
/**
 * Open `url` in the browser the user chose, or the OS default.
 *
 * Every link path funnels through here — the terminal's own handler, a stray
 * window.open, and an attempted navigation — so the scheme check and the
 * browser preference can never disagree between them.
 *
 * Returns false only when the URL itself was refused.
 */
function openLinkExternally(url) {
  if (!isSafeExternalUrl(url)) {
    dbgLog(`[links] refused unsafe URL: ${String(url).slice(0, 80)}`);
    return false;
  }
  const chosen = loadSettings().linkBrowser || '';
  if (chosen) {
    const match = browsers.listBrowsers().find((b) => b.id === chosen);
    const cmd = browsers.openCommand(match, url);
    if (cmd) {
      try {
        // spawn with an argv array — never a shell. The URL is remote-device
        // output, so building a shell string here would be command injection.
        const child = spawn(cmd.command, cmd.args, { detached: true, stdio: 'ignore' });
        child.unref();
        dbgLog(`[links] opened in ${chosen}`);
        return true;
      } catch (e) {
        dbgLog(`[links] ${chosen} failed to launch (${e.message}) — using the OS default`);
      }
    } else {
      dbgLog(`[links] chosen browser '${chosen}' is not installed — using the OS default`);
    }
  }
  shell.openExternal(url);
  return true;
}

function routeLinksToDefaultBrowser(win) {
  win.webContents.setWindowOpenHandler(({ url }) => {
    openLinkExternally(url);
    return { action: 'deny' };   // never open a browser of our own
  });

  // A link must not be able to navigate the app frame away from its own page.
  // In-page anchors (the user guide's contents list) keep working: they differ
  // from the current URL only by hash.
  win.webContents.on('will-navigate', (event, url) => {
    const current = win.webContents.getURL();
    const sameDoc = (a, b) => {
      try { const x = new URL(a), y = new URL(b); x.hash = ''; y.hash = ''; return x.href === y.href; }
      catch { return a === b; }
    };
    if (sameDoc(url, current)) return;
    event.preventDefault();
    openLinkExternally(url);
  });
}

function createNewWindow(opts = {}) {
  const { nativeImage } = require('electron');
  const iconPath = appIconPath();
  const win = new BrowserWindow({
    width: 1200,
    height: 800,
    minWidth: 800,
    minHeight: 500,
    title: `Prateek-Term v${app.getVersion()} (${getBuildNumber()})`,
    // macOS: inset traffic lights over our custom titlebar. Windows: frameless
    // with a native overlay giving min/max/close on the right. Linux: standard
    // frame (WM-drawn controls) — most reliable across desktop environments.
    ...(platform.isMac()
      ? { titleBarStyle: 'hiddenInset' }
      : platform.isWindows()
        ? { titleBarStyle: 'hidden', titleBarOverlay: { color: '#1e1e2e', symbolColor: '#cdd6f4', height: 36 } }
        : {}),
    backgroundColor: '#1e1e2e',
    icon: nativeImage.createFromPath(iconPath),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  routeLinksToDefaultBrowser(win);
  win.loadFile(
    path.join(__dirname, '..', 'renderer', 'index.html'),
    opts.secondary ? { query: { secondary: '1' } } : undefined,
  );
  // Force native title bar to show version after page load overrides it
  const versionTitle = `Prateek-Term v${app.getVersion()} (${getBuildNumber()})`;
  win.webContents.on('did-finish-load', () => win.setTitle(versionTitle));
  // Block the page-reload shortcuts (a reload kills every live session) WITHOUT
  // swallowing Ctrl+R — the terminal needs Ctrl+R for reverse-history-search.
  // macOS reload is Cmd+R; F5 reloads on all platforms. Ctrl+R is deliberately
  // left for the shell: the app menu has no reload accelerator, so Ctrl+R does
  // not reload on its own. (Previously this also blocked Ctrl+R, which broke
  // reverse-search in the terminal on every platform.)
  win.webContents.on('before-input-event', (event, input) => {
    if ((input.meta && input.key === 'r') || input.key === 'F5') event.preventDefault();
  });

  // Captured now: webContents is unreadable by the time 'closed' fires.
  const wcId = win.webContents.id;
  win.on('closed', () => closeWindowTerminals(wcId));

  return win;
}

/**
 * Tear down only what the closing window owned.
 *
 * This used to kill every PTY in the process, so closing the first window
 * SIGHUP'd the shell in every torn-off window and every MCP bridge session.
 * A PTY mid-tear-off has no owner, so no window's close can claim it.
 * app.on('window-all-closed') quits the app, which is what reaps the rest.
 */
function closeWindowTerminals(wcId) {
  for (const [id, term] of terminals) {
    if (terminalOwnerIds.get(id) !== wcId) continue;
    term.kill();
    terminals.delete(id);
    terminalOwners.delete(id);
    terminalOwnerIds.delete(id);
    handoff.discard(id);
  }
  pendingAutoConnect.delete(wcId);
}

function createWindow() {
  mainWindow = createNewWindow();
  mainWindow.on('closed', () => { mainWindow = null; });
}

app.whenReady().then(() => {
  // Set dock icon in dev mode (macOS ignores BrowserWindow icon)
  const iconPath = appIconPath();
  try {
    const { nativeImage } = require('electron');
    const dockIcon = nativeImage.createFromPath(iconPath);
    if (app.dock && !dockIcon.isEmpty()) {
      app.dock.setIcon(dockIcon);
    }
  } catch (e) {
    // icon not found in dev, not critical
  }

  const { version, buildNum, channel } = getVersionInfo();
  // Run rotation check at startup (catches age-based trigger even if app was idle)
  maybeRotateDebugLog();
  // Startup banner — logged once so support logs are self-describing
  dbgLog(`=== Prateek-Term ${version} (build ${buildNum}) starting ===`);
  dbgLog(`platform=${process.platform} arch=${process.arch} node=${process.version} electron=${process.versions.electron}`);
  dbgLog(`os=${os.type()} ${os.release()} | cpus=${os.cpus().length} | mem=${Math.round(os.totalmem()/1024/1024)}MB`);
  dbgLog(`userData=${app.getPath('userData')} home=${os.homedir()}`);

  app.setAboutPanelOptions({
    applicationName: 'Prateek-Term',
    applicationVersion: `${version} — ${channel}`,
    version: `Build ${buildNum}`,
    credits: 'Developed by Prateek Tripathi\ntripathiprateek@gmail.com\n\nLicensed under the Polyform Noncommercial License 1.0.0.\nNon-commercial use only. Attribution required for derivative works.\nFor commercial use, contact: tripathiprateek@gmail.com',
    copyright: '© 2026 Prateek Tripathi. All rights reserved.',
  });

  // Set application menu with "Prateek-Term" name
  const menuTemplate = [
    {
      label: 'Prateek-Term',
      submenu: [
        { label: 'About Prateek-Term', role: 'about' },
        { type: 'separator' },
        { label: 'Settings...', accelerator: 'CmdOrCtrl+,', click: () => mainWindow && mainWindow.webContents.send('open-settings') },
        { type: 'separator' },
        { label: 'Hide Prateek-Term', role: 'hide' },
        { label: 'Hide Others', role: 'hideOthers' },
        { label: 'Show All', role: 'unhide' },
        { type: 'separator' },
        { label: 'Quit Prateek-Term', role: 'quit' },
      ],
    },
    {
      label: 'Edit',
      submenu: [
        { role: 'copy' },
        { role: 'paste' },
        { role: 'selectAll' },
      ],
    },
    {
      label: 'View',
      submenu: [
        { role: 'toggleDevTools' },
        { type: 'separator' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { role: 'resetZoom' },
        { type: 'separator' },
        { role: 'togglefullscreen' },
      ],
    },
    {
      label: 'Window',
      submenu: [
        { label: 'New Window', accelerator: 'CmdOrCtrl+N', click: () => createNewWindow({ secondary: true }) },
        { type: 'separator' },
        { role: 'minimize' },
        { role: 'zoom' },
        { type: 'separator' },
        { role: 'front' },
      ],
    },
    {
      label: 'Help',
      submenu: [
        {
          label: 'User Guide',
          click: () => openUserGuide(),
        },
        {
          label: 'Check for Updates…',
          click: () => checkForUpdates(),
        },
        { type: 'separator' },
        {
          label: 'Visit GitHub Repository',
          click: () => shell.openExternal('https://github.com/tripathiprateek/prateek-term'),
        },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(menuTemplate));

  // Dock right-click menu (macOS)
  if (app.dock) {
    app.dock.setMenu(Menu.buildFromTemplate([
      { label: 'New Window', click: () => createNewWindow({ secondary: true }) },
    ]));
  }

  installQuickActionIfNeeded();

  // Check process.argv for a folder path passed by macOS when launching as the
  // default terminal (e.g. Finder "Open in Terminal" cold-launch).
  // macOS may pass the folder as argv[1] alongside Electron internals.
  // We check AFTER the app is ready (open-file fires earlier, but argv is always available).
  // Windows/Linux cold-launch: a prateekterm:// URL may be passed in argv.
  const argvUrl = process.argv.slice(1).find((a) => typeof a === 'string' && a.startsWith('prateekterm://'));

  const argvFolderPath = (() => {
    // Skip Electron/app internals — look for the first absolute path to an existing directory.
    const args = process.argv.slice(1);
    dbgLog(`[argv] checking for folder: [${args.join(', ')}]`);
    for (const arg of args) {
      if (!arg.startsWith('-') && path.isAbsolute(arg)) {
        try {
          if (fs.statSync(arg).isDirectory()) {
            return arg;
          }
        } catch { /* not a valid path */ }
      }
    }
    return null;
  })();

  if (argvUrl) {
    dbgLog(`[argv] found protocol url: ${argvUrl}`);
    // Defer until the window exists so handlePrateekTermUrl can queue/deliver.
    setTimeout(() => handlePrateekTermUrl(argvUrl), 0);
  } else if (argvFolderPath) {
    dbgLog(`[argv] found folder path: ${argvFolderPath}`);
    pendingFolderPaths.push(argvFolderPath);
  }

  createWindow();

  // Bring the MCP server copy that AI clients launch up to this build. Only a packaged
  // build has such a copy (dev runs server.js straight from the tree), and the refresh
  // never creates one — that stays the Register button's job. Running servers notice the
  // new file and exit so their client respawns them (see src/mcp/server.js).
  if (app.isPackaged) {
    const deployed = mcpDeploy.refreshDeployedServer({
      src:  bundledMcpServerPath(),
      dest: mcpServerPath(),
    });
    dbgLog(`[MCP] server copy: ${JSON.stringify(deployed)}`);
  }

  // Start MCP bridge if user has enabled it in settings
  startBridgeIfEnabled();

  // Check for updates on startup (5s delay so window is fully rendered first)
  // and then every 6 hours. Errors are silent.
  setTimeout(() => checkForUpdates(), 5000);
  setInterval(() => checkForUpdates(), UPDATE_CHECK_INTERVAL);
});

// Per-window close only reaps that window's PTYs (see closeWindowTerminals).
// Anything still running at quit — a PTY mid-tear-off with no owner, an scp
// transfer — is reaped here so nothing outlives the app.
app.on('will-quit', () => {
  for (const [, term] of terminals) { try { term.kill(); } catch { /* already gone */ } }
  terminals.clear();
  for (const [, proc] of scpTransfers) { try { proc.kill(); } catch { /* already gone */ } }
  scpTransfers.clear();
});

// The kills above only *request* exits. Closed windows already killed their
// PTYs and dropped them from `terminals`, so nothing there says whether any exit
// is still in flight. Quitting now frees Node's environment under those pending
// exits and aborts the process (SIGABRT). Hold the quit until each has been
// delivered, then quit again. See pty-exit-tracker.js.
// The MCP bridge stops first: a `connect` mid-drain would spawn a PTY the
// hang-up missed, and one after quitDrained would not be waited for at all.
let quitDrained = false;
app.on('will-quit', (event) => {
  bridge.stop();
  if (quitDrained || !exitTracker.pending) return;
  event.preventDefault();
  exitTracker.drain().then((ok) => {
    if (!ok) dbgLog('[quit] a PTY never reported its exit; quitting anyway');
    quitDrained = true;
    app.quit();
  });
});

app.on('window-all-closed', () => {
  app.quit();
});

app.on('activate', () => {
  if (!app.isReady()) return; // guard against early activate before app is ready
  const wins = BrowserWindow.getAllWindows();
  if (wins.length === 0) {
    createWindow();
  } else {
    // Focus the most recently active window
    wins[0].show();
    wins[0].focus();
  }
});

// ---------- Terminal Management ----------

// Delegates to the per-OS resolver (zsh/bash/sh on Unix; pwsh/powershell/cmd on Windows).
function findShell() {
  return platform.findShell();
}

ipcMain.handle('terminal:create', (event, options = {}) => {
  // Capture the webContents that created this terminal so data is routed to
  // the correct window — torn-off windows must NOT have data sent to mainWindow.
  const ownerContents = event.sender;
  const id = ++terminalIdCounter;
  // Resolve bare command names (e.g. "ssh") to a full path — node-pty on Windows
  // can't spawn a name that isn't an absolute path. No-op on macOS/Linux.
  const shell = platform.resolveCommand(options.shell || findShell());
  // Login flag (-l) only applies to Unix shells; Windows shells take no login arg.
  const defaultArgs = platform.loginShellArgs();
  dbgLog(`[pty:${id}] create shell="${shell}" args=[${(options.args||defaultArgs).join(',')}] cwd="${options.cwd||'(default)'}" cols=${options.cols||80} rows=${options.rows||24} customCmd=${!!options.shell}`);
  // Use -l (login shell) by default on Unix so ~/.bash_profile / ~/.zprofile are
  // sourced and the PTY inherits the user's full PATH (NVM, Homebrew, Go, etc.) —
  // the same environment iTerm2/Terminal.app provide. Callers can pass args: []
  // explicitly to opt out (e.g. SSH or custom shell connections).
  const args = options.args || defaultArgs;

  let cwd = options.cwd || process.env.HOME || '/';
  // Ensure cwd is a readable DIRECTORY (not a file path).
  try {
    const st = fs.statSync(cwd);
    if (!st.isDirectory()) {
      // Received a file path — use its parent directory instead.
      dbgLog(`[pty] cwd "${cwd}" is a file, using dirname`);
      cwd = path.dirname(cwd);
    }
    fs.accessSync(cwd, fs.constants.R_OK);
  } catch {
    dbgLog(`[pty] cwd "${cwd}" not accessible, falling back to HOME`);
    cwd = process.env.HOME || '/';
    try {
      fs.accessSync(cwd, fs.constants.R_OK);
    } catch {
      cwd = '/';
    }
  }

  const env = { ...process.env, ...(options.env || {}) };
  env.TERM = 'xterm-256color';
  env.COLORTERM = 'truecolor';
  // Ensure UTF-8 locale on Unix so vim/less/man render Unicode (box-drawing
  // chars etc.) correctly — apps launched from the macOS Dock may inherit no
  // locale and fall back to Latin-1. Windows uses code pages, not LANG/LC_ALL,
  // so we don't set them there.
  if (!platform.isWindows()) {
    if (!env.LANG)   env.LANG   = 'en_US.UTF-8';
    if (!env.LC_ALL) env.LC_ALL = 'en_US.UTF-8';
    if (!env.PATH) {
      env.PATH = '/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin';
    }
  }
  // Prevent SSH from opening a GUI password dialog.
  // Password injection for SSH is handled by the renderer auto-type (see app.js).
  delete env.SSH_ASKPASS;
  delete env.SSH_ASKPASS_REQUIRE;

  // Last-resort shell if the chosen one fails to spawn: cmd.exe on Windows, /bin/sh on Unix.
  const fallbackShell = platform.isWindows() ? (process.env.COMSPEC || 'cmd.exe') : '/bin/sh';
  let term;
  try {
    term = spawnTracked(shell, args, {
      name: 'xterm-256color',
      cols: options.cols || 80,
      rows: options.rows || 24,
      cwd,
      env,
    });
    dbgLog(`[pty:${id}] spawned pid=${term.pid} shell="${shell}" cwd="${cwd}"`);
  } catch (err) {
    dbgLog(`[pty:${id}] spawn failed shell="${shell}" cwd="${cwd}" err="${err.message}" — falling back to ${fallbackShell}`);
    dbgLog(`[pty] Failed to spawn shell "${shell}" in "${cwd}": ${err.message}`);
    term = spawnTracked(fallbackShell, platform.isWindows() ? [] : args, {
      name: 'xterm-256color',
      cols: options.cols || 80,
      rows: options.rows || 24,
      cwd: platform.isWindows() ? (process.env.USERPROFILE || os.homedir()) : '/',
      env,
    });
    dbgLog(`[pty:${id}] fallback spawned pid=${term.pid}`);
  }

  terminals.set(id, term);
  terminalOwners.set(id, ownerContents);
  terminalOwnerIds.set(id, ownerContents.id);
  // UI-spawned PTYs are NOT auto-registered with the MCP bridge. Sharing a
  // live user terminal with AI clients means the AI writes to the same PTY
  // the user is typing in — sentinel markers (MTERM_DONE_…) leak into the
  // user's view, and the AI can clobber mid-command state. MCP clients must
  // spawn their own session via `connect` (which registers its own buffer).

  term.onData((data) => {
    // Mid-tear-off this PTY has no window to render into. Hold the output
    // rather than sending it to the window that just let go of the tab.
    if (handoff.hold(id, data)) return;
    const owner = terminalOwners.get(id);
    if (owner && !owner.isDestroyed()) {
      owner.send('terminal:data', { id, data });
    }
    // No bridge.appendOutput here — see ownership comment above.
  });

  // Collect askpass temp scripts to delete when the PTY exits
  const cleanupFiles = options._cleanupFiles || [];

  term.onExit(({ exitCode, signal }) => {
    dbgLog(`[pty:${id}] exit code=${exitCode} signal=${signal||'none'} pid=${term.pid}`);
    const owner = terminalOwners.get(id);
    terminals.delete(id);
    terminalOwners.delete(id);
    terminalOwnerIds.delete(id);
    handoff.discard(id);
    // Clean up SSH_ASKPASS helper scripts written by wrapWithAskpass
    for (const f of cleanupFiles) {
      try { fs.unlinkSync(f); } catch { /* already gone */ }
    }
    if (owner && !owner.isDestroyed()) {
      owner.send('terminal:exit', { id, exitCode, signal });
    }
  });

  // Build a copy-pasteable echo: single-quote any token with spaces/metachars
  // (e.g. the cloudflared / jump-host `ProxyCommand=… … …` value) so pasting
  // the line into a shell doesn't split it — an unquoted ProxyCommand makes
  // cloudflared run bare and fail with "unable to find config file".
  const quoteForDisplay = (tok) => {
    const s = String(tok);
    if (s !== '' && /^[A-Za-z0-9_./:=@%+-]+$/.test(s)) return s;
    const q = String.fromCharCode(39);
    return q + s.split(q).join(q + '\\' + q + q) + q;
  };
  const debugCmd = [shell, ...args].map(quoteForDisplay).join(' ');
  return { id, debugCmd };
});

// Re-route terminal data to the new owner window (used by tab tear-off)
ipcMain.handle('terminal:adopt', (event, id) => {
  // Drain the hold FIRST, even if the PTY has since died: its final output is
  // what explains why, and dropping it leaves the new window blank.
  const lost = handoff.overflowed(id);
  const backlog = handoff.end(id);
  for (const data of backlog) event.sender.send('terminal:data', { id, data });
  if (!terminals.has(id)) {
    dbgLog(`[pty:${id}] adopt FAILED — terminal exited during the hand-off (replayed ${backlog.length} chunk(s))`);
    return { success: false, lostOutput: lost };
  }
  terminalOwners.set(id, event.sender);
  terminalOwnerIds.set(id, event.sender.id);
  dbgLog(`[pty:${id}] adopted by new window (replayed ${backlog.length} held chunk(s)${lost ? ', some output was dropped' : ''})`);
  return { success: true, lostOutput: lost };
});

// The old window has let go of a torn-off tab. Hold the PTY's output until the
// new window adopts it; without this the gap between the two is a black hole,
// and a full-screen app (screen/tmux/vim) never resends what it lost.
ipcMain.on('terminal:release', (event, { id }) => {
  if (!terminals.has(id)) return;
  handoff.begin(id);
  terminalOwners.delete(id);
  terminalOwnerIds.delete(id);
  dbgLog(`[pty:${id}] released by old window — holding output until adopted`);
});

ipcMain.on('terminal:input', (event, { id, data }) => {
  const term = terminals.get(id);
  if (term) {
    term.write(data);
  }
});

ipcMain.on('terminal:resize', (event, { id, cols, rows }) => {
  const term = terminals.get(id);
  if (term) {
    try {
      term.resize(cols, rows);
    } catch (e) {
      // ignore resize errors
    }
  }
});

ipcMain.on('terminal:kill', (event, { id }) => {
  const term = terminals.get(id);
  if (term) {
    dbgLog(`[pty:${id}] kill requested pid=${term.pid}`);
    term.kill();
    terminals.delete(id);
  } else {
    dbgLog(`[pty:${id}] kill requested but terminal not found (already exited?)`);
  }
});

// ---------- Connection Protocol Handlers ----------
// All command-building functions are imported from ./ssh-utils.js

ipcMain.handle('connection:connect', (event, profile) => {
  const authDesc = profile.authType === 'password' ? 'password' : (profile.pemFile ? 'key-file' : profile.pemText ? 'key-pasted' : 'agent');
  dbgLog(`[connect] protocol=${profile.protocol} host=${profile.host} port=${profile.port||'default'} user=${profile.username||'(none)'} auth=${authDesc} strictHost=${!!profile.strictHostOff}`);
  if (profile.protocol === 'ssh') {
    const mode = profile.sshMode || 'terminal';
    dbgLog(`[connect] ssh mode=${mode} compression=${!!profile.compression}`);
    switch (mode) {
      case 'sftp':
        return buildSFTPCommand(profile);
      case 'scp':
        return buildSCPCommand(profile);
      default:
        return buildSSHCommand(profile);
    }
  }

  switch (profile.protocol) {
    case 'telnet':
      return buildTelnetCommand(profile);
    case 'ftp':
      return buildFTPCommand(profile);
    default:
      dbgLog(`[connect] ERROR unknown protocol: ${profile.protocol}`);
      throw new Error(`Unknown protocol: ${profile.protocol}`);
  }
});

// ---------- Connection Profile Storage ----------

function loadProfiles() {
  const p = getProfilesPath();
  try {
    if (fs.existsSync(p)) {
      const profiles = JSON.parse(fs.readFileSync(p, 'utf-8'));
      dbgLog(`[profiles] loaded ${profiles.length} profiles from "${p}"`);
      return profiles;
    }
    dbgLog(`[profiles] no file at "${p}" — returning empty list`);
  } catch (e) {
    dbgLog(`[profiles] ERROR loading from "${p}": ${e.message}`);
    dbgLog('[profiles] load failed: ' + e.message);
  }
  return [];
}

function saveProfiles(profiles) {
  const p = getProfilesPath();
  try {
    const dir = path.dirname(p);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(p, JSON.stringify(profiles, null, 2), 'utf-8');
    dbgLog(`[profiles] saved ${profiles.length} profiles to "${p}"`);
  } catch (e) {
    dbgLog(`[profiles] ERROR saving to "${p}": ${e.message}`);
    dbgLog('[profiles] save failed: ' + e.message);
  }
}

ipcMain.handle('profiles:load', () => loadProfiles());

ipcMain.handle('profiles:save', (event, profiles) => {
  saveProfiles(profiles);
  return true;
});

// ---------- Settings ----------

ipcMain.handle('settings:load', () => {
  const s = loadSettings();
  s.profilesPath = getProfilesPath();
  dbgLog(`[settings] loaded mcpEnabled=${s.mcpEnabled} mcpPort=${s.mcpPort||'default'} debugLogging=${s.debugLogging} profilesPath="${s.profilesPath}"`);
  return s;
});

ipcMain.handle('settings:save', (event, settings) => {
  const oldPath = getProfilesPath();
  saveSettings(settings);
  const newPath = getProfilesPath();
  dbgLog(`[settings] saved mcpEnabled=${settings.mcpEnabled} mcpPort=${settings.mcpPort||'default'} debugLogging=${settings.debugLogging}`);
  if (oldPath !== newPath) {
    dbgLog(`[settings] profiles path changed "${oldPath}" → "${newPath}"`);
    if (fs.existsSync(oldPath) && !fs.existsSync(newPath)) {
      try {
        const dir = path.dirname(newPath);
        if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
        fs.copyFileSync(oldPath, newPath);
        dbgLog(`[settings] migrated profiles file to "${newPath}"`);
      } catch (e) {
        dbgLog(`[settings] ERROR migrating profiles file: ${e.message}`);
        dbgLog('[profiles] migration failed: ' + e.message);
      }
    }
  }
  if (settings.mcpEnabled) {
    if (!bridge.isRunning()) startBridgeIfEnabled();
  } else {
    if (bridge.isRunning()) dbgLog('[settings] mcpEnabled=false — stopping bridge');
    bridge.stop();
  }
  return true;
});

ipcMain.handle('mcp:status', () => ({
  running: bridge.isRunning(),
  port:    bridge.getPort(),
  // Which server file clients launch and whether it is this build's — shown in Settings → AI / MCP.
  server:  mcpDeploy.describeServer({ src: bundledMcpServerPath(), dest: mcpServerPath() }),
}));

// ── MCP auto-registration ────────────────────────────────────────────────────
// Finds an executable on PATH (`which`/`where`) or among fallback paths.
function findExec(name, fallbacks = []) {
  return Promise.resolve(platform.whichBin(name, fallbacks));
}

// Where the MCP server.js lives, per OS/build. Packaged builds run it from a
// copy under ~/.prateek-term/mcp/ (asar can't be executed by external Node);
// dev runs it straight from the source tree. Side-effect-free — the copy is
// performed by mcp:register.
function mcpServerPath() {
  if (app.isPackaged) {
    return path.join(os.homedir(), '.prateek-term', 'mcp', 'server.js');
  }
  return path.join(app.getAppPath(), 'src', 'mcp', 'server.js');
}

// The server.js that ships inside this build. A packaged build keeps it unpacked beside
// app.asar (an external Node cannot execute a script from inside the asar); dev has no
// copy at all and runs it from the tree, so bundled and deployed are the same file.
function bundledMcpServerPath() {
  return app.isPackaged
    ? path.join(app.getAppPath().replace('app.asar', 'app.asar.unpacked'), 'src', 'mcp', 'server.js')
    : mcpServerPath();
}

// Resolve the node binary to launch the MCP server with, per OS.
function mcpNodePath() {
  const candidates = platform.isWindows()
    ? [path.join(process.env.ProgramFiles || 'C:\\Program Files', 'nodejs', 'node.exe')]
    : ['/opt/homebrew/bin/node', '/usr/local/bin/node', '/usr/bin/node'];
  return findExec(platform.isWindows() ? 'node.exe' : 'node', candidates);
}

// Returns the exact {command,args} an AI client needs to launch the MCP server,
// with paths resolved for the current OS. Used by the "Copy Config JSON"
// snippet so it never hardcodes a macOS .app path.
ipcMain.handle('mcp:get-config', async () => {
  const nodePath = await mcpNodePath();
  return { command: nodePath || 'node', args: [mcpServerPath()] };
});

ipcMain.handle('mcp:register', async () => {
  // When packaged, node_modules are inside the asar and can't be loaded by external Node.
  // Solution: copy server.js to ~/.prateek-term/mcp/ and install its deps there.
  let serverPath;
  if (app.isPackaged) {
    const mcpDir = path.join(os.homedir(), '.prateek-term', 'mcp');
    if (!fs.existsSync(mcpDir)) fs.mkdirSync(mcpDir, { recursive: true });
    const srcServer = bundledMcpServerPath();
    const destServer = path.join(mcpDir, 'server.js');
    fs.copyFileSync(srcServer, destServer);
    // Install MCP SDK if not present
    const destPkg = path.join(mcpDir, 'package.json');
    if (!fs.existsSync(destPkg)) {
      fs.writeFileSync(destPkg, JSON.stringify({ name: 'prateek-term-mcp', private: true, dependencies: { '@modelcontextprotocol/sdk': '*' } }));
    }
    const nodeModules = path.join(mcpDir, 'node_modules', '@modelcontextprotocol');
    if (!fs.existsSync(nodeModules)) {
      const { execSync } = require('child_process');
      // Electron packaged apps have a minimal PATH that often excludes the dirs
      // where npm/node live (Homebrew on macOS). Extend PATH so npm is found.
      const extraPaths = platform.isWindows()
        ? []
        : ['/opt/homebrew/bin', '/usr/local/bin', path.join(os.homedir(), '.npm-global', 'bin')];
      const envPATH = extraPaths.length
        ? (process.env.PATH || '') + path.delimiter + extraPaths.join(path.delimiter)
        : (process.env.PATH || '');
      try {
        dbgLog(`[MCP] npm install in ${mcpDir}`);
        execSync('npm install --omit=dev', { cwd: mcpDir, timeout: 60000, stdio: 'pipe', env: { ...process.env, PATH: envPATH } });
        dbgLog('[MCP] npm install succeeded');
      } catch (e) {
        dbgLog(`[MCP ERROR] npm install failed: ${e.message}`);
      }
    }
    serverPath = destServer;
  } else {
    serverPath = path.join(app.getAppPath(), 'src', 'mcp', 'server.js');
  }
  const results = {};

  const claudeCandidates = platform.isWindows()
    ? [path.join(process.env.APPDATA || '', 'npm', 'claude.cmd')]
    : ['/opt/homebrew/bin/claude', '/usr/local/bin/claude',
       path.join(os.homedir(), '.npm-global', 'bin', 'claude'),
       path.join(os.homedir(), '.local', 'bin', 'claude')];
  const [nodePath, claudePath] = await Promise.all([
    mcpNodePath(),
    findExec(platform.isWindows() ? 'claude.cmd' : 'claude', claudeCandidates),
  ]);

  // ── Claude Code ──────────────────────────────────────────────────────────
  if (!claudePath) {
    results.claudeCode = { ok: false, message: 'claude CLI not found — install Claude Code first.' };
  } else if (!nodePath) {
    results.claudeCode = { ok: false, message: 'node not found — install Node.js first.' };
  } else {
    await new Promise((resolve) => {
      const cmd = `"${claudePath}" mcp add --scope user --transport stdio prateek-term -- "${nodePath}" "${serverPath}"`;
      exec(cmd, (err, stdout, stderr) => {
        if (!err) {
          results.claudeCode = { ok: true, message: 'Registered with Claude Code.' };
        } else {
          const msg = (stderr || err.message || '').toLowerCase();
          if (msg.includes('already') || msg.includes('exists')) {
            results.claudeCode = { ok: true, message: 'Already registered with Claude Code.' };
          } else {
            results.claudeCode = { ok: false, message: stderr || err.message };
          }
        }
        resolve();
      });
    });
  }

  // ── Claude Desktop ───────────────────────────────────────────────────────
  const desktopCfgPath = platform.claudeDesktopConfigPath();
  try {
    let cfg = {};
    if (fs.existsSync(desktopCfgPath)) {
      cfg = JSON.parse(fs.readFileSync(desktopCfgPath, 'utf8'));
    }
    cfg.mcpServers = cfg.mcpServers || {};
    cfg.mcpServers['prateek-term'] = {
      command: nodePath || 'node',
      args: [serverPath],
    };
    const dir = path.dirname(desktopCfgPath);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(desktopCfgPath, JSON.stringify(cfg, null, 2), 'utf8');
    results.claudeDesktop = { ok: true, message: 'Registered with Claude Desktop.' };
  } catch (e) {
    results.claudeDesktop = { ok: false, message: e.message };
  }

  return results;
});

ipcMain.handle('settings:choose-path', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Choose hosts file location',
    properties: ['openDirectory'],
    message: 'Select the folder where Prateek-Term will store connection-profiles.json',
  });
  if (result.canceled || !result.filePaths.length) return null;
  return path.join(result.filePaths[0], 'connection-profiles.json');
});

// ===== Session Persistence =====

const SESSION_PATH = path.join(app.getPath('userData'), 'session.json');

// session.json belongs to the primary window alone.
//
// Every window runs the same renderer, so every window used to write this one
// file. Tear a tab off a 5-tab window and quit: both windows fire beforeunload
// in undefined order, and if the 1-tab window lands last it is the whole saved
// session. Worse, a secondary window starts empty by design — it never calls
// restoreSession — so closing an unused one took the "no tabs left" branch and
// deleted session.json outright.
//
// Secondary windows are not restored on launch, so nothing is lost by refusing
// their writes. Guarding here rather than in the renderer covers every caller
// at once, and main is the side that actually knows which window is primary.
function isPrimaryWindow(sender) {
  return !!mainWindow && !mainWindow.isDestroyed() && sender === mainWindow.webContents;
}

// Synchronous save so beforeunload can block until written
ipcMain.on('session:save-sync', (event, data) => {
  // Answer first, on every path: an unanswered sendSync hangs that renderer.
  event.returnValue = true;
  if (!isPrimaryWindow(event.sender)) {
    dbgLog('[session] save ignored - not the primary window');
    return;
  }
  try {
    fs.writeFileSync(SESSION_PATH, JSON.stringify(data, null, 2), 'utf8');
    dbgLog(`[session] saved ${(data.tabs||[]).length} tabs to "${SESSION_PATH}"`);
  } catch (e) {
    dbgLog(`[session] save error: ${e.message}`);
  }
});

ipcMain.handle('session:load', () => {
  try {
    if (!fs.existsSync(SESSION_PATH)) return null;
    const raw = fs.readFileSync(SESSION_PATH, 'utf8');
    const data = JSON.parse(raw);
    dbgLog(`[session] loaded ${(data.tabs||[]).length} tabs saved at ${data.savedAt}`);
    return data;
  } catch (e) {
    dbgLog(`[session] load error: ${e.message}`);
    return null;
  }
});

ipcMain.on('session:clear', (event) => {
  if (!isPrimaryWindow(event.sender)) {
    dbgLog('[session] clear ignored - not the primary window');
    return;
  }
  try {
    if (fs.existsSync(SESSION_PATH)) fs.unlinkSync(SESSION_PATH);
    dbgLog('[session] cleared');
  } catch (e) {
    dbgLog(`[session] clear error: ${e.message}`);
  }
});

// ===== Debug Log IPC =====

ipcMain.handle('debug:getLog', () => {
  try {
    if (!fs.existsSync(DEBUG_LOG_PATH)) return { content: '', path: DEBUG_LOG_PATH, size: 0 };
    const content = fs.readFileSync(DEBUG_LOG_PATH, 'utf8');
    const size = fs.statSync(DEBUG_LOG_PATH).size;
    return { content, path: DEBUG_LOG_PATH, size };
  } catch (e) {
    return { content: `Error reading log: ${e.message}`, path: DEBUG_LOG_PATH, size: 0 };
  }
});

ipcMain.on('debug:clearLog', () => {
  try { if (fs.existsSync(DEBUG_LOG_PATH)) fs.writeFileSync(DEBUG_LOG_PATH, ''); } catch {}
});

ipcMain.on('debug:openLogFolder', () => {
  const { shell } = require('electron');
  // Ensure file exists so Finder can highlight it
  if (!fs.existsSync(DEBUG_LOG_PATH)) {
    try { fs.writeFileSync(DEBUG_LOG_PATH, ''); } catch {}
  }
  shell.showItemInFolder(DEBUG_LOG_PATH);
});

ipcMain.handle('debug:rotateLog', () => {
  rotateDebugLog();
  dbgLog('[log] manual rotation triggered');
  return { ok: true };
});

/** Return metadata for the current log + all numbered archives. */
ipcMain.handle('debug:listArchives', () => {
  const s = loadSettings();
  const maxFiles = Math.max(1, parseInt(s.logRotateMaxFiles ?? LOG_ROTATE_DEFAULTS.logRotateMaxFiles, 10));
  const entries = [];
  for (let i = 0; i <= maxFiles; i++) {
    const p = i === 0 ? DEBUG_LOG_PATH : `${DEBUG_LOG_PATH}.${i}`;
    if (fs.existsSync(p)) {
      try {
        const stat = fs.statSync(p);
        entries.push({ index: i, path: p, size: stat.size, mtime: stat.mtimeMs });
      } catch {}
    }
  }
  return entries;
});

// ---------- SSH Config Import / Export ----------
// parseSSHConfig and profilesToSSHConfig are imported from ./ssh-utils.js

ipcMain.handle('profiles:import-ssh-config', async () => {
  const res = await dialog.showOpenDialog(mainWindow, {
    title: 'Import SSH Config',
    message: 'Select an OpenSSH config file (e.g. ~/.ssh/config)',
    properties: ['openFile'],
    filters: [
      { name: 'SSH Config', extensions: ['config', 'conf', 'cfg', '*'] },
      { name: 'All Files', extensions: ['*'] },
    ],
  });
  if (res.canceled || !res.filePaths.length) return null;
  try {
    const text = fs.readFileSync(res.filePaths[0], 'utf-8');
    return parseSSHConfig(text);
  } catch (e) {
    dbgLog('[ssh-config] import failed: ' + e.message);
    return null;
  }
});

ipcMain.handle('profiles:import-json', async () => {
  const res = await dialog.showOpenDialog(mainWindow, {
    title: 'Import Prateek-Term JSON',
    properties: ['openFile'],
    filters: [{ name: 'JSON', extensions: ['json'] }],
  });
  if (res.canceled || !res.filePaths.length) return null;
  try {
    const data = JSON.parse(fs.readFileSync(res.filePaths[0], 'utf-8'));
    return Array.isArray(data) ? data : null;
  } catch (e) {
    return null;
  }
});

ipcMain.handle('profiles:export-ssh-config', async (event, profiles) => {
  const res = await dialog.showSaveDialog(mainWindow, {
    title: 'Export as SSH Config',
    defaultPath: path.join(process.env.HOME || '', 'prateek-term-hosts.ssh'),
    filters: [
      { name: 'SSH Config', extensions: ['ssh', 'config', 'conf'] },
      { name: 'All Files', extensions: ['*'] },
    ],
  });
  if (res.canceled || !res.filePath) return false;
  try {
    fs.writeFileSync(res.filePath, profilesToSSHConfig(profiles), 'utf-8');
    return true;
  } catch (e) {
    return false;
  }
});

ipcMain.handle('profiles:export-json', async (event, profiles) => {
  const res = await dialog.showSaveDialog(mainWindow, {
    title: 'Export as JSON',
    defaultPath: path.join(process.env.HOME || '', 'prateek-term-hosts.json'),
    filters: [{ name: 'JSON', extensions: ['json'] }],
  });
  if (res.canceled || !res.filePath) return false;
  try {
    fs.writeFileSync(res.filePath, JSON.stringify(profiles, null, 2), 'utf-8');
    return true;
  } catch (e) {
    return false;
  }
});

// ── Actions export ────────────────────────────────────────────────────────
ipcMain.handle('actions:export', async (_, actions) => {
  const res = await dialog.showSaveDialog(mainWindow, {
    title: 'Export Actions',
    defaultPath: path.join(process.env.HOME || '', 'actions-export.json'),
    filters: [{ name: 'JSON', extensions: ['json'] }],
  });
  if (res.canceled || !res.filePath) return false;
  try {
    // Strip IDs — they are regenerated on import
    const payload = actions.map(({ name, script }) => ({ name, script }));
    fs.writeFileSync(res.filePath, JSON.stringify(payload, null, 2), 'utf-8');
    return true;
  } catch (e) {
    return false;
  }
});

// ── Actions import ────────────────────────────────────────────────────────
ipcMain.handle('actions:import', async () => {
  const res = await dialog.showOpenDialog(mainWindow, {
    title: 'Import Actions',
    properties: ['openFile'],
    filters: [{ name: 'JSON', extensions: ['json'] }],
  });
  if (res.canceled || !res.filePaths.length) return null;
  try {
    const data = JSON.parse(fs.readFileSync(res.filePaths[0], 'utf-8'));
    if (!Array.isArray(data)) return null;
    // Accept objects that have at least a non-empty name string
    return data.filter(a => a && typeof a.name === 'string' && a.name.trim());
  } catch (e) {
    return null;
  }
});

// ── User Guide window ────────────────────────────────────────────────────
let userGuideWindow = null;
function openUserGuide() {
  if (userGuideWindow && !userGuideWindow.isDestroyed()) {
    userGuideWindow.focus();
    return;
  }
  userGuideWindow = new BrowserWindow({
    width: 1020,
    height: 860,
    minWidth: 700,
    minHeight: 500,
    title: 'Prateek-Term — User Guide',
    backgroundColor: '#1e1e2e',
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  // In dev: docs/ is at project root. When packaged: extraResources puts it in Resources/docs/
  const guidePath = app.isPackaged
    ? path.join(process.resourcesPath, 'docs', 'user-guide.html')
    : path.join(__dirname, '../../docs/user-guide.html');
  routeLinksToDefaultBrowser(userGuideWindow);
  userGuideWindow.loadFile(guidePath, { query: { v: app.getVersion() } });
  userGuideWindow.on('closed', () => { userGuideWindow = null; });
}

// ── Help window ──────────────────────────────────────────────────────────
let helpWindow = null;
// Cloudflare Access — detect cloudflared binary.
// overridePath: user-supplied path from the connection form (optional).
ipcMain.handle('cloudflared:find', (_event, overridePath) => {
  return findCloudflared(overridePath || null);
});

// Is there a usable Cloudflare Access token cached for this host? The SSH
// ProxyCommand runs cloudflared non-interactively and can't log in itself, so
// the renderer checks this before connecting and offers a login if needed.
ipcMain.handle('cloudflared:token-status', (_event, hostname) => {
  return cloudflareTokenStatus(hostname);
});

// Translate raw SSH/cloudflared failure output into an actionable hint, or null.
ipcMain.handle('ssh:error-hint',        (_, text) => sshErrorHint(text));
ipcMain.handle('cloudflared:error-hint', (_event, text) => {
  return cloudflareErrorHint(text);
});

// Run `cloudflared access login <url>` — opens the browser for SSO and caches a
// token. Resolves once the token file appears (or on error/timeout). The user
// completes the auth in their browser; we never handle their credentials.
ipcMain.handle('cloudflared:login', async (_event, { hostname, cloudflaredPath } = {}) => {
  if (!hostname) return { ok: false, message: 'No hostname provided' };
  const bin = cloudflaredPath || (findCloudflared(null) || {}).path || 'cloudflared';
  const url = `https://${hostname}`;
  dbgLog(`[cloudflared] access login ${url} via ${bin}`);
  return new Promise((resolve) => {
    let done = false;
    const finish = (r) => { if (!done) { done = true; try { child.kill(); } catch { /* already gone */ } resolve(r); } };
    const child = spawn(bin, ['access', 'login', url], { stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    const onData = (d) => {
      out += d.toString();
      if (/Successfully fetched your token/i.test(out)) finish({ ok: true, message: 'Logged in to Cloudflare Access.' });
    };
    child.stdout.on('data', onData);
    child.stderr.on('data', onData);
    child.on('error', (e) => finish({ ok: false, message: e.message }));
    child.on('exit', (code) => {
      if (cloudflareTokenStatus(hostname).status === 'valid') finish({ ok: true, message: 'Logged in to Cloudflare Access.' });
      else finish({ ok: false, message: cloudflareErrorHint(out) || `cloudflared login exited (code ${code}).` });
    });
    // Cap the wait so a never-completed browser login doesn't hang forever.
    setTimeout(() => {
      const st = cloudflareTokenStatus(hostname).status;
      finish(st === 'valid' ? { ok: true, message: 'Logged in to Cloudflare Access.' } : { ok: false, message: 'Login timed out — complete the browser sign-in and try again.' });
    }, 120000);
  });
});

ipcMain.handle('help:open', () => {
  if (helpWindow && !helpWindow.isDestroyed()) {
    helpWindow.focus();
    return;
  }
  helpWindow = new BrowserWindow({
    width: 980,
    height: 820,
    minWidth: 700,
    minHeight: 500,
    title: 'Prateek-Term — Help',
    backgroundColor: '#1e1e2e',
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  routeLinksToDefaultBrowser(helpWindow);
  // Use the canonical user-guide.html — single source of truth for all docs.
  const guidePath = app.isPackaged
    ? path.join(process.resourcesPath, 'docs', 'user-guide.html')
    : path.join(__dirname, '../../docs/user-guide.html');
  helpWindow.loadFile(guidePath, { query: { v: app.getVersion() } });
  helpWindow.on('closed', () => { helpWindow = null; });
});

// ── Renderer error bridge ────────────────────────────────────────────────
ipcMain.on('debug:rendererError', (_, msg) => {
  dbgLog(`[renderer-error] ${msg}`);
});

// ── Default Terminal IPC ─────────────────────────────────────────────────

// Per-OS shell integration modules (lazy-required so a missing/foreign module
// never breaks startup). macOS keeps the native LaunchServices addon; Windows
// uses a registry context menu; Linux uses a .desktop entry.
function getIntegration() {
  if (platform.isWindows()) return require('./integrations/win-integrations');
  if (platform.isLinux())   return require('./integrations/linux-integrations');
  return null;
}

ipcMain.handle('defaultTerminal:isDefault', () => {
  dbgLog('[default-terminal] isDefault query');
  if (platform.isMac()) {
    if (!defaultTerminalAddon) return { isDefault: false, nativeAvailable: false };
    return {
      isDefault: defaultTerminalAddon.isDefaultTerminal(),
      nativeAvailable: defaultTerminalAddon.nativeAvailable,
      currentBundleId: defaultTerminalAddon.getDefaultTerminalBundleId(),
    };
  }
  // Windows/Linux: "is the Open in Prateek-Term integration installed?"
  try {
    const integ = getIntegration();
    return { isDefault: integ ? integ.isRegistered() : false, nativeAvailable: true };
  } catch (e) {
    return { isDefault: false, nativeAvailable: false, error: e.message };
  }
});

ipcMain.handle('defaultTerminal:set', () => {
  dbgLog('[default-terminal] set as default requested');
  if (platform.isMac()) {
    if (!defaultTerminalAddon || !defaultTerminalAddon.nativeAvailable) {
      return { ok: false, error: 'Native addon not compiled. Run: npm run rebuild:native' };
    }
    try {
      defaultTerminalAddon.setDefaultTerminal();
      dbgLog('[default-terminal] setDefaultTerminal() called');
      return { ok: true };
    } catch (e) {
      dbgLog(`[default-terminal] setDefaultTerminal failed: ${e.message}`);
      return { ok: false, error: e.message };
    }
  }
  // Windows/Linux: install the "Open in Prateek-Term" integration for the
  // current executable.
  try {
    const integ = getIntegration();
    if (!integ) return { ok: false, error: 'Unsupported platform' };
    // For AppImage, app.getPath('exe') is the ephemeral mount binary — the
    // .desktop must point at the real .AppImage file (in $APPIMAGE) so it can
    // be relaunched. Pass the icon so Linux can install it into the user theme.
    const exePath = process.env.APPIMAGE || app.getPath('exe');
    integ.register(exePath, appIconPath());
    dbgLog('[default-terminal] integration registered');
    return { ok: true };
  } catch (e) {
    dbgLog(`[default-terminal] integration register failed: ${e.message}`);
    return { ok: false, error: e.message };
  }
});

// ── Update IPC ───────────────────────────────────────────────────────────
ipcMain.handle('update:check',       (_, opts) => checkForUpdates(opts || {}));
ipcMain.handle('update:get-version', ()        => getVersionInfo());
ipcMain.on(   'update:open-url',     (_, url)  => {
  try {
    const parsed = new URL(url);
    if (parsed.protocol === 'https:' && parsed.hostname === 'github.com') {
      shell.openExternal(url);
    }
  } catch { /* invalid URL — ignore */ }
});

// Terminal link clicks. Validated here, not in the renderer: the renderer is
// the side rendering untrusted remote output, so it is not the side that gets
// to decide what the OS is allowed to launch.
ipcMain.handle('shell:openExternal', (_event, url) => {
  // Validated in main, not the renderer: the renderer is the side rendering
  // untrusted remote output, so it is not the side that decides what launches.
  if (!openLinkExternally(url)) return { ok: false, reason: 'unsupported-scheme' };
  return { ok: true };
});

// Browsers the user can pick between in Settings. '' (system default) is added
// by the renderer; this reports only what is actually installed.
ipcMain.handle('browsers:list', () => ({ browsers: browsers.listBrowsers() }));

ipcMain.handle('dialog:openFile', async (event, options = {}) => {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: options.title || 'Select File',
    properties: ['openFile'],
    filters: options.filters || [{ name: 'All Files', extensions: ['*'] }],
  });

  if (result.canceled || result.filePaths.length === 0) {
    return null;
  }

  return result.filePaths[0];
});

ipcMain.handle('dialog:selectDirectory', async (event, options = {}) => {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: options.title || 'Select Directory',
    properties: ['openDirectory'],
  });

  if (result.canceled || result.filePaths.length === 0) {
    return null;
  }

  return result.filePaths[0];
});

// Launch Chrome with SOCKS5 proxy pre-configured.
// filterMode 'none'    → all traffic through tunnel (bypass loopback only)
// filterMode 'exclude' → proxy all except listed IPs/hosts (--proxy-bypass-list)
// filterMode 'include' → proxy only listed IPs/hosts via PAC (everything else direct)
ipcMain.handle('shell:openChromeProxy', async (event, { port, filterMode, filterList }) => {
  const p = parseInt(port, 10);
  if (!p || p < 1 || p > 65535) throw new Error(`Invalid port: ${port}`);
  const chromeBin = platform.chromePath();
  if (!chromeBin) {
    throw new Error('Google Chrome / Chromium not found. Install it to launch a proxied browser.');
  }

  let proxyFlags;
  if (filterMode === 'include' && filterList && filterList.trim()) {
    const pacUrl = buildIncludePacUrl(p, filterList);
    proxyFlags = `--proxy-pac-url="${pacUrl}"`;
  } else if (filterMode === 'exclude' && filterList && filterList.trim()) {
    const entries = filterList.split(',').map(s => s.trim()).filter(Boolean).join(';');
    proxyFlags = `--proxy-server="socks5://127.0.0.1:${p}" --proxy-bypass-list="<-loopback>;${entries}"`;
  } else {
    proxyFlags = `--proxy-server="socks5://127.0.0.1:${p}" --proxy-bypass-list="<-loopback>"`;
  }

  const userDataDir = path.join(os.tmpdir(), `chrome-proxy-${p}`);
  const cmd = `"${chromeBin}" ${proxyFlags} --user-data-dir="${userDataDir}"`;
  return new Promise((resolve, reject) => {
    exec(cmd, (err) => {
      if (err) reject(err);
      else resolve(true);
    });
  });
});

// ---------- Remote CWD Detection ----------

ipcMain.handle('terminal:getCwd', (event, { id }) => {
  const term = terminals.get(id);
  if (!term || !term.pid) {
    dbgLog(`[pty:${id}] getCwd — terminal not found or no pid`);
    return null;
  }
  // Windows has no lsof / /proc — skip; drag-drop just falls back to the home dir.
  if (platform.isWindows()) return null;
  try {
    // Linux exposes the shell's cwd directly as a symlink — cheaper than lsof.
    if (platform.isLinux()) {
      try {
        const cwd = fs.readlinkSync(`/proc/${term.pid}/cwd`);
        dbgLog(`[pty:${id}] getCwd (/proc) pid=${term.pid} → "${cwd}"`);
        return cwd;
      } catch { /* fall through to lsof */ }
    }
    // Read CWD directly from the shell process — no commands injected into the terminal.
    // lsof -p <pid> -a -d cwd -Fn emits lines like "fcwd" then "n/path/to/dir".
    const output = require('child_process').execFileSync(
      'lsof', ['-p', String(term.pid), '-a', '-d', 'cwd', '-Fn'],
      { timeout: 2000, encoding: 'utf8' }
    );
    const line = output.split('\n').find(l => l.startsWith('n'));
    const cwd = line ? line.slice(1).trim() : null;
    dbgLog(`[pty:${id}] getCwd pid=${term.pid} → "${cwd||'(null)'}"`);
    return cwd;
  } catch (e) {
    dbgLog(`[pty:${id}] getCwd lsof failed pid=${term.pid} err="${e.message}"`);
    return null;
  }
});

// ---------- SCP Drag-and-Drop Upload ----------

ipcMain.handle('scp:upload', (event, { filePath, fileName, profile, remotePath }) => {
  const transferId = ++scpTransferId;
  const senderContents = event.sender; // send events back to originating window

  // Use buildCommonSSHFlags so drag-drop SCP gets the same auth flags as the
  // SSH terminal: PreferredAuthentications, HostKeyAlgorithms, ConnectTimeout,
  // pemFile -i / IdentitiesOnly, strictHostOff, compression, etc.
  const flags = ['-O', ...buildCommonSSHFlags(profile)]; // -O = force legacy SCP protocol

  // ProxyCommand — inherit jump host / Cloudflare tunnel from profile,
  // so drag-drop SCP works even when the target is only reachable via a jump host.
  if (profile.cloudflareAccess) {
    flags.push(...buildCloudflareProxyFlags(profile.cloudflaredPath || null));
  } else if (profile.proxyEnabled) {
    flags.push(...buildJumpHostProxyCommand(profile));
  }

  // Recursive flag for directories
  let isDirectory = false;
  try { isDirectory = fs.statSync(filePath).isDirectory(); } catch { /* let scp report the error */ }
  if (isDirectory) flags.push('-r');
  if (profile.port && profile.port !== 22) {
    flags.push('-P', String(profile.port));
  }

  const userHost = profile.username
    ? `${profile.username}@${profile.host}`
    : profile.host;

  const dest = remotePath ? `${remotePath}/` : '~/';
  flags.push(filePath, `${userHost}:${dest}`);

  // Use wrapWithAskpass for password injection — works without sshpass installed.
  // SSH_ASKPASS_REQUIRE=force makes OpenSSH call the askpass script even in a
  // headless PTY (no controlling terminal) instead of prompting interactively.
  const wrapped = wrapWithAskpass('scp', flags, profile);
  dbgLog(`[scp:${transferId}] upload "${fileName}" → ${userHost}:${dest} isDir=${isDirectory} pemFile=${!!profile.pemFile} hasPassword=${!!profile.password}`);
  dbgLog(`[scp:${transferId}] cmd: ${wrapped.command} ${wrapped.args.join(' ')}`);
  if (Object.keys(wrapped.env || {}).length) {
    dbgLog(`[scp:${transferId}] env: ${Object.keys(wrapped.env).join(', ')}`);
  }

  const env = { ...process.env, ...(wrapped.env || {}) };
  env.TERM = 'xterm-256color';

  let proc;
  try {
    proc = spawnTracked(platform.resolveCommand(wrapped.command), wrapped.args, {
      name: 'xterm-256color',
      cols: 120,
      rows: 10,
      cwd: process.env.HOME || '/',
      env,
    });
  } catch (err) {
    // Clean up askpass temp files if spawn fails
    for (const f of (wrapped._cleanupFiles || [])) {
      try { fs.unlinkSync(f); } catch { /* already gone */ }
    }
    dbgLog(`[scp:${transferId}] spawn error: ${err.message}`);
    return { transferId, error: err.message };
  }

  scpTransfers.set(transferId, proc);

  let scpOutput = ''; // accumulate output for error reporting
  const progressRegex = /(\d+)%/;
  proc.onData((data) => {
    scpOutput += data;
    dbgLog(`[scp:${transferId}] output: ${data.replace(/\r?\n/g, ' ').trim()}`);
    const match = data.match(progressRegex);
    if (match && !senderContents.isDestroyed()) {
      senderContents.send('scp:progress', { transferId, fileName, percent: parseInt(match[1], 10) });
    }
  });

  proc.onExit(({ exitCode }) => {
    scpTransfers.delete(transferId);
    // Clean up askpass temp files written by wrapWithAskpass
    for (const f of (wrapped._cleanupFiles || [])) {
      try { fs.unlinkSync(f); } catch { /* already gone */ }
    }
    if (exitCode !== 0) {
      // Extract last non-empty line as the error message for the UI
      const errLine = scpOutput.split(/\r?\n/).map(l => l.trim()).filter(Boolean).pop() || '';
      dbgLog(`[scp:${transferId}] FAILED code=${exitCode} file="${fileName}" last_output="${errLine}"`);
      if (!senderContents.isDestroyed()) {
        senderContents.send('scp:complete', {
          transferId, fileName, success: false,
          error: errLine || `SCP exited with code ${exitCode}`,
        });
      }
    } else {
      dbgLog(`[scp:${transferId}] OK file="${fileName}"`);
      if (!senderContents.isDestroyed()) {
        senderContents.send('scp:complete', { transferId, fileName, success: true, error: null });
      }
    }
  });

  return { transferId };
});

ipcMain.on('scp:cancel', (event, { transferId }) => {
  const proc = scpTransfers.get(transferId);
  if (proc) {
    dbgLog(`[scp:${transferId}] cancelled by user`);
    proc.kill();
    scpTransfers.delete(transferId);
  }
});

// Save pasted PEM key to a temp file with 0600 permissions and return its path
ipcMain.handle('key:saveTempKey', (event, pemContent) => {
  const keysDir = path.join(app.getPath('userData'), 'temp-keys');
  if (!fs.existsSync(keysDir)) {
    fs.mkdirSync(keysDir, { recursive: true, mode: 0o700 });
  }

  const hash = crypto.createHash('sha256').update(pemContent).digest('hex').slice(0, 12);
  const keyPath = path.join(keysDir, `pasted-key-${hash}`);

  fs.writeFileSync(keyPath, pemContent, { mode: 0o600 });
  dbgLog(`[key] saved pasted PEM to "${keyPath}" (hash=${hash})`);
  return keyPath;
});

// ===== Session Logging =====

const logStreams = new Map(); // logId → fs.WriteStream

/**
 * Strip all ANSI/VT escape sequences from a string so log files contain
 * only printable text.  Handles:
 *   • CSI sequences  ESC [ ... final      (colours, cursor, erase, etc.)
 *   • OSC sequences  ESC ] ... BEL/ST     (window title, hyperlinks)
 *   • DCS / PM / APC / SOS               (device control / paste mode)
 *   • Simple 2-char ESC sequences         (ESC c, ESC =, ESC >, …)
 *   • Lone CR (\r) not followed by LF     (terminal carriage returns)
 *   • C0 control chars except \t \n \r
 */
function stripAnsi(raw) {
  return raw
    // OSC:  ESC ] ... (BEL or ESC \)
    .replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, '')
    // DCS / PM / APC / SOS:  ESC [P X ^ _] ... ST
    .replace(/\x1b[PX\^_][^\x1b]*(?:\x1b\\|$)/g, '')
    // CSI:  ESC [ [param bytes] [intermediate bytes] final byte
    .replace(/\x1b\[[\x30-\x3f]*[\x20-\x2f]*[\x40-\x7e]/g, '')
    // Other 2-char ESC sequences  ESC <char>
    .replace(/\x1b[\x20-\x7e]/g, '')
    // Bare ESC (shouldn't be left but clean up)
    .replace(/\x1b/g, '')
    // C0 controls except TAB (\x09), LF (\x0a), CR (\x0d)
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, '')
    // Lone CR → newline so lines don't overwrite each other in text editors
    .replace(/\r(?!\n)/g, '\n');
}

ipcMain.handle('log:start', async () => {
  const now = new Date();
  const stamp = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}_${String(now.getHours()).padStart(2, '0')}${String(now.getMinutes()).padStart(2, '0')}${String(now.getSeconds()).padStart(2, '0')}`;
  const defaultName = `session_${stamp}.log`;

  const result = await dialog.showSaveDialog(mainWindow, {
    title: 'Save Session Log',
    defaultPath: path.join(app.getPath('documents'), defaultName),
    filters: [{ name: 'Log Files', extensions: ['log', 'txt'] }, { name: 'All Files', extensions: ['*'] }],
  });

  if (result.canceled || !result.filePath) {
    dbgLog('[log] session log dialog cancelled');
    return null;
  }

  const logId = `log-${Date.now()}`;
  const stream = fs.createWriteStream(result.filePath, { flags: 'a', encoding: 'utf8' });
  logStreams.set(logId, stream);
  dbgLog(`[log:${logId}] started → "${result.filePath}"`);
  return { logId, filePath: result.filePath };
});

ipcMain.on('log:write', (event, { logId, data }) => {
  const stream = logStreams.get(logId);
  if (stream) stream.write(stripAnsi(data));
});

ipcMain.on('log:stop', (event, { logId }) => {
  const stream = logStreams.get(logId);
  if (stream) {
    dbgLog(`[log:${logId}] stopped`);
    stream.end();
    logStreams.delete(logId);
  }
});

// ===== Serial Port Handlers =====

ipcMain.handle('serial:list-ports', async () => {
  const ports = await SerialPort.list();
  dbgLog(`[serial] list-ports found ${ports.length}: ${ports.map(p=>p.path).join(', ')||'(none)'}`);
  return ports;
});

ipcMain.handle('serial:connect', (event, { port, baudRate, dataBits, stopBits, parity, rtscts, xon }) => {
  dbgLog(`[serial] connect port="${port}" baud=${baudRate} data=${dataBits} stop=${stopBits} parity=${parity} rtscts=${!!rtscts} xon=${!!xon}`);
  return new Promise((resolve, reject) => {
    const id = `serial-${Date.now()}`;
    const sp = new SerialPort({
      path: port,
      baudRate: parseInt(baudRate, 10),
      dataBits: parseInt(dataBits, 10),
      stopBits: parseFloat(stopBits),
      parity,
      rtscts: !!rtscts,
      xon: !!xon,
      autoOpen: false,
    });

    sp.open((err) => {
      if (err) {
        dbgLog(`[serial] open FAILED port="${port}" err="${err.message}"`);
        reject(new Error(err.message));
        return;
      }
      dbgLog(`[serial:${id}] opened port="${port}"`);

      sp.on('data', (data) => {
        const str = data.toString('binary');
        if (!event.sender.isDestroyed()) {
          event.sender.send('serial:data', { id, data: str });
        }
        // Feed MCP output buffer (no-op if session is not MCP-managed)
        bridge.appendOutput(id, str);
      });

      sp.on('close', () => {
        dbgLog(`[serial:${id}] closed port="${port}"`);
        serialConnections.delete(id);
        if (!event.sender.isDestroyed()) {
          event.sender.send('serial:exit', { id });
        }
      });

      sp.on('error', (spErr) => {
        dbgLog(`[serial:${id}] error: "${spErr.message}"`);
        if (!event.sender.isDestroyed()) {
          event.sender.send('serial:exit', { id, error: spErr.message });
        }
      });

      serialConnections.set(id, sp);
      resolve({ id });
    });
  });
});

ipcMain.on('serial:write', (event, { id, data }) => {
  const sp = serialConnections.get(id);
  if (sp?.isOpen) sp.write(Buffer.from(data, 'binary'));
});

ipcMain.on('serial:close', (event, { id }) => {
  const sp = serialConnections.get(id);
  if (sp?.isOpen) sp.close();
  serialConnections.delete(id);
});

// ── MCP Bridge lifecycle helpers ──────────────────────────────────────────────

function buildSSHCommandForProfile(profile) {
  // If the profile uses a pasted PEM key, write it to a temp file so SSH can use it
  let resolvedProfile = profile;
  const cleanupFiles = [];
  if (profile.pemText && !profile.pemFile) {
    const keysDir = path.join(app.getPath('userData'), 'temp-keys');
    if (!fs.existsSync(keysDir)) fs.mkdirSync(keysDir, { recursive: true, mode: 0o700 });
    const hash = crypto.createHash('sha256').update(profile.pemText).digest('hex').slice(0, 12);
    const keyPath = path.join(keysDir, `pasted-key-${hash}`);
    fs.writeFileSync(keyPath, profile.pemText, { mode: 0o600 });
    resolvedProfile = { ...profile, pemFile: keyPath };
    cleanupFiles.push(keyPath);
  }

  if (resolvedProfile.protocol === 'ssh') {
    const result = buildSSHCommand(resolvedProfile);
    const cmd = { ...result, _cleanupFiles: [...(result._cleanupFiles || []), ...cleanupFiles] };
    dbgLog(`[MCP bridge] SSH command: ${cmd.command} ${cmd.args.join(' ')}`);
    return cmd;
  }
  switch ((resolvedProfile.protocol || '').toLowerCase()) {
    case 'telnet': return buildTelnetCommand(resolvedProfile);
    case 'ftp':    return buildFTPCommand(resolvedProfile);
    default:
      dbgLog(`[MCP] non-SSH protocol "${resolvedProfile.protocol}" — falling back to local shell`);
      return { command: findShell(), args: ['-l'], env: {}, _cleanupFiles: cleanupFiles };
  }
}

function spawnPtyForBridge(options) {
  // Resolve bare commands (ssh/scp/…) to a full path so node-pty can spawn them on Windows.
  const shell    = platform.resolveCommand(options.shell || findShell());
  const args     = options.args  || ['-l'];
  // os.homedir() works on every platform; $HOME is Unix-only (unset on
  // Windows, where the old '/' fallback was an invalid cwd).
  let   cwd      = os.homedir() || '/';
  const env      = { ...process.env, ...(options.env || {}) };
  env.TERM       = 'xterm-256color';
  env.COLORTERM  = 'truecolor';
  if (!platform.isWindows()) {
    if (!env.LANG)   env.LANG   = 'en_US.UTF-8';
    if (!env.LC_ALL) env.LC_ALL = 'en_US.UTF-8';
  }
  // Ensure SSH can find the agent socket (Electron launched from the Dock may
  // strip it on macOS). On Win/Linux we trust the inherited env.
  if (!env.SSH_AUTH_SOCK) {
    const sock = platform.sshAgentSock();
    if (sock) env.SSH_AUTH_SOCK = sock;
  }
  delete env.SSH_ASKPASS;
  delete env.SSH_ASKPASS_REQUIRE;
  // profile= is what distinguishes "the client omitted profileName" from
  // "the profile resolved wrongly" — without it both look identical here.
  dbgLog(`[MCP bridge] spawnPtyForBridge: profile=${options.profileName || '(none — inline)'} shell=${shell} args=[${args.join(', ')}] SSH_AUTH_SOCK=${env.SSH_AUTH_SOCK || 'unset'}`);

  const id   = ++terminalIdCounter;
  // Register the output buffer BEFORE spawning so no early PTY data is lost
  bridge.ensureBuf(id);
  const term = spawnTracked(shell, args, { name: 'xterm-256color', cols: options.cols || 200, rows: options.rows || 50, cwd, env });
  // Tag with profile name so remove_profile can detect active sessions
  if (options.profileName) term._profileName = options.profileName;
  terminals.set(id, term);

  term.onData((data) => {
    bridge.appendOutput(id, data);
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('terminal:data', { id, data });
    }
  });

  // Auto-type passwords for SSH sessions created via MCP. One entry per hop,
  // each answering only the prompt that names its own host — a jump-host
  // connection is asked twice, and the target's password must not be sent to
  // the jump host.
  let pwdBuf = '';
  const pwdQueue = buildPasswordQueue(options._pwdProfile);
  if (pwdQueue.length) {
    term.onData((data) => {
      if (!pwdQueue.length) return;   // every hop answered
      pwdBuf = (pwdBuf + data).slice(-256);
      // answerPasswordPrompt removes the matched entry, so a retry prompt
      // ("Permission denied, try again") cannot re-send the same password.
      const pwd = answerPasswordPrompt(pwdQueue, pwdBuf);
      if (pwd !== null) {
        pwdBuf = '';
        setTimeout(() => term.write(pwd + '\r'), 300);
      }
    });
  }

  const cleanupFiles = options._cleanupFiles || [];
  term.onExit(({ exitCode }) => {
    // Record before the delete: runScpTransfer's wait loop breaks the moment
    // this id leaves `terminals`, then reads the code back to judge the
    // transfer. Judging by output text instead once turned a byte-perfect
    // upload into an HTTP 500 — see scpFailed in http-bridge.js.
    bridge.noteExit(id, exitCode);
    terminals.delete(id);
    for (const f of cleanupFiles) { try { fs.unlinkSync(f); } catch { /* gone */ } }
  });

  return Promise.resolve({ id: String(id) });
}

function serialConnectForBridge(opts) {
  return new Promise((resolve, reject) => {
    const id = `serial-mcp-${Date.now()}`;
    const sp = new SerialPort({
      path: opts.port, baudRate: parseInt(opts.baudRate, 10) || 115200,
      dataBits: parseInt(opts.dataBits, 10) || 8, stopBits: parseFloat(opts.stopBits) || 1,
      parity: opts.parity || 'none', autoOpen: false,
    });
    sp.open((err) => {
      if (err) return reject(new Error(err.message));
      sp.on('data', (data) => { bridge.appendOutput(id, data.toString('binary')); });
      sp.on('close', () => { serialConnections.delete(id); });
      serialConnections.set(id, sp);
      resolve({ id });
    });
  });
}

function startBridgeIfEnabled() {
  const settings = loadSettings();
  if (!settings.mcpEnabled) { dbgLog('[MCP] disabled in settings — bridge not started'); return; }
  if (bridge.isRunning()) { dbgLog('[MCP] bridge already running'); return; }
  dbgLog(`[MCP] starting bridge on port ${settings.mcpPort || 29419}`);
  bridge.start({
    terminals,
    serialConns:     serialConnections,
    loadProfiles:    () => loadProfiles(),
    saveProfiles:    (profiles) => saveProfiles(profiles),
    broadcastProfilesChanged: () => {
      BrowserWindow.getAllWindows().forEach(w => {
        if (!w.isDestroyed()) w.webContents.send('profiles:changed');
      });
    },
    connectProfile:  (p) => Promise.resolve(buildSSHCommandForProfile(p)),
    spawnPty:        spawnPtyForBridge,
    writeInput:      (id, data) => { const t = terminals.get(Number(id)); if (t) t.write(data); },
    killSession:     (id) => { const t = terminals.get(Number(id)); if (t) { t.kill(); terminals.delete(Number(id)); } },
    listSerialPorts: () => SerialPort.list(),
    serialConnect:   serialConnectForBridge,
    serialWrite:     (id, data) => { const sp = serialConnections.get(id); if (sp?.isOpen) sp.write(Buffer.from(data, 'binary')); },
    serialClose:     (id) => { const sp = serialConnections.get(id); if (sp?.isOpen) sp.close(); serialConnections.delete(id); },
    getVersion:      () => app.getVersion(),
    port:            settings.mcpPort || 29419,
    log:             (msg) => dbgLog(`[MCP] ${msg}`),
    logErr:          (msg) => dbgLog(`[MCP ERROR] ${msg}`),
  });
}
