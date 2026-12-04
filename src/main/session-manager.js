'use strict';
/**
 * PTY sessions without Electron: which owner a terminal belongs to, where its
 * output goes, and the tab tear-off hand-off between owners.
 *
 * An owner is anything with { id, send(channel, payload), isDestroyed() } — an
 * Electron webContents in the desktop app, a WebSocket connection in a headless
 * daemon. Nothing here imports Electron, so both can share it.
 *
 * Extracted from main.js unchanged in behaviour. The MCP bridge still spawns its
 * own sessions in main.js; it shares this manager's `terminals` map and id space
 * so list/kill/remove_profile see every session.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { createHandoff } = require('./pty-handoff');
const { answerPasswordPrompt } = require('./ssh-utils');

/**
 * Type saved passwords into a PTY as ssh asks for them, then disarm.
 *
 * Main does this (not the renderer) so a browser never has to hold a saved
 * password. Each queue entry answers only the prompt naming its own user@host
 * (ssh-utils answerPasswordPrompt). The danger is a queue left armed: it would
 * type a stored password into the shell the next time any output says
 * "password". So it always disarms — when the last entry is typed, when the
 * caller ends it (the renderer saw a shell prompt), or after a safety timeout.
 *
 * @param {{write: Function}} term
 * @param {Array} queue   from ssh-utils buildPasswordQueue; copied, not mutated
 * @param {{typeDelayMs?: number, timeoutMs?: number, onDone?: Function}} [opts]
 */
function armPasswords(term, queue, { typeDelayMs = 300, timeoutMs = 120000, onDone = () => {} } = {}) {
  let pending = Array.isArray(queue) && queue.length ? [...queue] : null;
  let buf = '';
  let timer = null;

  const stop = (why, notify) => {
    if (!pending) return;
    pending = null;
    buf = '';
    clearTimeout(timer);
    if (notify) onDone(why);
  };

  if (pending) {
    timer = setTimeout(() => stop('timeout', true), timeoutMs);
    if (timer && typeof timer.unref === 'function') timer.unref();
  }

  return {
    get pending() { return !!pending; },
    feed(data) {
      if (!pending) return;
      // Rolling tail so a prompt split across two chunks still matches.
      buf = (buf + data).slice(-256);
      const pwd = answerPasswordPrompt(pending, buf);
      if (pwd === null) return;
      buf = '';
      // 300 ms: enough time for ssh to put the PTY in no-echo mode.
      setTimeout(() => { try { term.write(`${pwd}\r`); } catch { /* exited */ } }, typeDelayMs);
      if (!pending.length) stop('answered', true);
    },
    end: () => stop('ended', true),
    cancel: () => stop('cancelled', false),
  };
}

/** Quote one token so a logged command can be pasted back into a shell intact. */
function quoteForDisplay(tok) {
  const s = String(tok);
  if (s !== '' && /^[A-Za-z0-9_./:=@%+-]+$/.test(s)) return s;
  const q = String.fromCharCode(39);
  return q + s.split(q).join(q + '\\' + q + q) + q;
}

/**
 * The copy-pasteable echo of what was spawned. Unquoted, a cloudflared or
 * jump-host `ProxyCommand=… … …` value splits into words and fails when pasted.
 */
function displayCommand(shell, args) {
  return [shell, ...args].map(quoteForDisplay).join(' ');
}

/**
 * Decide what a new local PTY runs, in which folder, with which environment.
 *
 * @param {object} options   renderer request: { shell, args, cwd, env, cols, rows, _cleanupFiles }
 * @param {object} deps      { platform, env = process.env, log }
 */
function resolveSpawn(options = {}, { platform, env: baseEnv = process.env, log = () => {} }) {
  // Bare names (e.g. "ssh") need a full path for node-pty on Windows; no-op elsewhere.
  const shell = platform.resolveCommand(options.shell || platform.findShell());
  // Login shell by default on Unix so ~/.zprofile etc. give the PTY the user's
  // full PATH. Callers pass args: [] to opt out (SSH or custom commands).
  const args = options.args || platform.loginShellArgs();

  const home = baseEnv.HOME || '/';
  let cwd = options.cwd || home;
  try {
    if (!fs.statSync(cwd).isDirectory()) {
      log(`[pty] cwd "${cwd}" is a file, using dirname`);
      cwd = path.dirname(cwd);
    }
    fs.accessSync(cwd, fs.constants.R_OK);
  } catch {
    log(`[pty] cwd "${cwd}" not accessible, falling back to HOME`);
    cwd = home;
    try { fs.accessSync(cwd, fs.constants.R_OK); } catch { cwd = '/'; }
  }

  const env = { ...baseEnv, ...(options.env || {}) };
  env.TERM = 'xterm-256color';
  env.COLORTERM = 'truecolor';
  // A UTF-8 locale so vim/less/man render Unicode; apps launched from the macOS
  // Dock may inherit none. Windows uses code pages, not LANG/LC_ALL.
  if (!platform.isWindows()) {
    if (!env.LANG)   env.LANG   = 'en_US.UTF-8';
    if (!env.LC_ALL) env.LC_ALL = 'en_US.UTF-8';
    if (!env.PATH) env.PATH = '/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin';
  }
  // Never let ssh open a GUI password dialog; password entry is handled elsewhere.
  delete env.SSH_ASKPASS;
  delete env.SSH_ASKPASS_REQUIRE;

  const windows = platform.isWindows();
  return {
    shell, args, cwd, env,
    cols: options.cols || 80,
    rows: options.rows || 24,
    requestedCwd: options.cwd || '(default)',
    custom: !!options.shell,
    // Last resort if the chosen shell fails to spawn.
    fallbackShell: windows ? (baseEnv.COMSPEC || 'cmd.exe') : '/bin/sh',
    fallbackArgs: windows ? [] : args,
    fallbackCwd: windows ? (baseEnv.USERPROFILE || os.homedir()) : '/',
    cleanupFiles: options._cleanupFiles || [],
  };
}

/**
 * @param {object} deps
 * @param {Function} deps.spawn    (file, args, opts) => pty — main.js passes its exit-tracked spawn
 * @param {Function} [deps.log]
 * @param {object}   [deps.handoff] tear-off buffer (pty-handoff); injectable for tests
 */
function createSessionManager({
  spawn, log = () => {}, handoff = createHandoff(), typeDelayMs = 300, authTimeoutMs = 120000,
}) {
  const terminals = new Map(); // id -> pty (the MCP bridge reads this too)
  const auths = new Map();     // id -> armPasswords handle, while a password may still be typed
  const owners = new Map();    // id -> owner
  // An owner (webContents) cannot be read once its window has closed, so its id
  // is recorded separately — that is what window-close cleanup matches against.
  const ownerIds = new Map();  // id -> owner.id
  let counter = 0;

  const nextId = () => ++counter;

  function setOwner(id, owner) {
    owners.set(id, owner);
    ownerIds.set(id, owner.id);
  }

  function forget(id) {
    const auth = auths.get(id);
    if (auth) auth.cancel();
    auths.delete(id);
    terminals.delete(id);
    owners.delete(id);
    ownerIds.delete(id);
    handoff.discard(id);
  }

  function spawnWithFallback(id, spec) {
    const opts = (cwd) => ({ name: 'xterm-256color', cols: spec.cols, rows: spec.rows, cwd, env: spec.env });
    try {
      const term = spawn(spec.shell, spec.args, opts(spec.cwd));
      log(`[pty:${id}] spawned pid=${term.pid} shell="${spec.shell}" cwd="${spec.cwd}"`);
      return term;
    } catch (err) {
      log(`[pty:${id}] spawn failed shell="${spec.shell}" cwd="${spec.cwd}" err="${err.message}" — falling back to ${spec.fallbackShell}`);
      const term = spawn(spec.fallbackShell, spec.fallbackArgs, opts(spec.fallbackCwd));
      log(`[pty:${id}] fallback spawned pid=${term.pid}`);
      return term;
    }
  }

  /** Spawn a PTY owned by `owner`; its output and exit are sent to that owner. */
  function create(owner, spec) {
    const id = nextId();
    log(`[pty:${id}] create shell="${spec.shell}" args=[${spec.args.join(',')}] cwd="${spec.requestedCwd}" cols=${spec.cols} rows=${spec.rows} customCmd=${spec.custom}`);
    const term = spawnWithFallback(id, spec);
    terminals.set(id, term);
    setOwner(id, owner);
    // UI-spawned PTYs are NOT registered with the MCP bridge: an AI writing into
    // the user's own terminal would leak sentinel markers and clobber state.

    const auth = armPasswords(term, spec.passwordQueue, {
      typeDelayMs,
      timeoutMs: authTimeoutMs,
      onDone: () => {
        auths.delete(id);
        const current = owners.get(id);
        if (current && !current.isDestroyed()) current.send('terminal:auth', { id, pending: false });
      },
    });
    if (auth.pending) auths.set(id, auth);

    term.onData((data) => {
      // Before the hold: a password prompt is answered even mid-tear-off.
      auth.feed(data);
      // Mid-tear-off this PTY has no window; hold rather than send to the one
      // that just let go. The hold must short-circuit before the owner lookup.
      if (handoff.hold(id, data)) return;
      const current = owners.get(id);
      if (current && !current.isDestroyed()) current.send('terminal:data', { id, data });
    });

    term.onExit(({ exitCode, signal }) => {
      log(`[pty:${id}] exit code=${exitCode} signal=${signal || 'none'} pid=${term.pid}`);
      const current = owners.get(id);
      forget(id);
      for (const f of spec.cleanupFiles) {
        try { fs.unlinkSync(f); } catch { /* already gone */ }
      }
      if (current && !current.isDestroyed()) current.send('terminal:exit', { id, exitCode, signal });
    });

    return id;
  }

  /** A new owner takes over a released PTY (tab tear-off, or a reconnect). */
  function adopt(owner, id) {
    // Drain the hold FIRST so the new owner gets whatever was held.
    const lostOutput = handoff.overflowed(id);
    const backlog = handoff.end(id);
    for (const data of backlog) owner.send('terminal:data', { id, data });
    if (!terminals.has(id)) {
      log(`[pty:${id}] adopt FAILED — terminal exited during the hand-off (replayed ${backlog.length} chunk(s))`);
      return { success: false, lostOutput, authPending: false };
    }
    setOwner(id, owner);
    log(`[pty:${id}] adopted by new window (replayed ${backlog.length} held chunk(s)${lostOutput ? ', some output was dropped' : ''})`);
    // The new window must keep waiting if main is still typing a password.
    return { success: true, lostOutput, authPending: auths.has(id) };
  }

  /** The old owner let go; hold output until someone adopts. No owner's close can claim it meanwhile. */
  function release(id) {
    if (!terminals.has(id)) return;
    handoff.begin(id);
    owners.delete(id);
    ownerIds.delete(id);
    log(`[pty:${id}] released by old window — holding output until adopted`);
  }

  /** The renderer reached a shell prompt: authentication is over, type nothing more. */
  function endAuth(id) {
    const auth = auths.get(id);
    if (auth) auth.end();
  }

  function input(id, data) {
    const term = terminals.get(id);
    if (term) term.write(data);
  }

  function resize(id, cols, rows) {
    const term = terminals.get(id);
    if (!term) return;
    try { term.resize(cols, rows); } catch { /* ignore resize errors */ }
  }

  function kill(id) {
    const term = terminals.get(id);
    if (!term) {
      log(`[pty:${id}] kill requested but terminal not found (already exited?)`);
      return;
    }
    log(`[pty:${id}] kill requested pid=${term.pid}`);
    term.kill();
    terminals.delete(id);
  }

  /**
   * Tear down only what the closing owner owned. Killing every PTY here once
   * SIGHUP'd other windows' shells and every MCP session. A PTY mid-tear-off has
   * no owner, so no close can claim it; quit (killAll) reaps the rest.
   */
  function closeOwner(ownerId) {
    for (const [id, term] of terminals) {
      if (ownerIds.get(id) !== ownerId) continue;
      term.kill();
      forget(id);
    }
  }

  /** App quit: kill everything still running so nothing outlives the process. */
  function killAll() {
    for (const [, term] of terminals) {
      try { term.kill(); } catch { /* already gone */ }
    }
    terminals.clear();
  }

  return {
    terminals,
    nextId,
    get: (id) => terminals.get(id),
    create, adopt, release, endAuth, input, resize, kill, closeOwner, killAll,
  };
}

module.exports = { createSessionManager, resolveSpawn, quoteForDisplay, displayCommand, armPasswords };
