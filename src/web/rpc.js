'use strict';
/**
 * The web client's dispatcher: browser calls arrive on the desktop's IPC channel
 * names (see src/main/preload.js), so the unchanged renderer works over a
 * WebSocket. This is where the rules for a shared, multi-person server live:
 *
 *  - What runs is decided here, from the person's STORED profile. A browser-sent
 *    shell/args is ignored — accepting it would let any signed-in person run any
 *    command they like through a profile. A local tab is the server's own login
 *    shell (see createLocal), never a browser-chosen program.
 *  - The browser never sees a secret: profiles come back stripped (user-store),
 *    and the echoed command is redacted (a jump host's argv holds its password).
 *  - A person can only touch their own PTYs.
 *
 * Channels the web client does not implement yet answer null, so the renderer
 * degrades instead of breaking.
 */

const { resolveSpawn, displayCommand } = require('../main/session-manager');
const { buildPasswordQueue, parseSSHConfig, profilesToSSHConfig } = require('../main/ssh-utils');
const { redactSecrets } = require('../main/redact');

const size = (n, fallback, max) => {
  const v = Math.trunc(Number(n));
  return Number.isFinite(v) && v >= 2 && v <= max ? v : fallback;
};

function createRpc({ sessions, store, buildCommand, platform, env = process.env, log = () => {} }) {
  const ptyOwner = new Map(); // pty id -> email of the person who opened it

  const mine = (c, id) => ptyOwner.get(Number(id)) === c.email && sessions.terminals.has(Number(id));

  /**
   * A "local" tab is a login shell on this server, as the service user. Anyone
   * past Cloudflare Access may open one (the owner's decision). The browser's
   * shell/args/cwd are still ignored: its cwd is a path on the person's own computer.
   */
  function createLocal(c, options) {
    // Settings → General → "Allow local terminals" (web only). Unset means on.
    if (store.loadJSON(c.email, 'settings', {}).webLocalShell === false) {
      throw new Error('Local terminals are turned off in Settings → General.');
    }
    const spec = resolveSpawn({ cols: size(options.cols, 80, 500), rows: size(options.rows, 24, 200) }, { platform, env, log });
    const id = sessions.create(c.owner, spec);
    ptyOwner.set(id, c.email);
    log(`[web] ${c.email} opened pty:${id} as a local shell (${spec.shell})`);
    return { id, debugCmd: null, authPending: false };
  }

  function create(c, options) {
    if (!options.profileId) return createLocal(c, options);
    const profile = store.getProfile(c.email, options.profileId);
    if (!profile) throw new Error('No saved profile with that id for your account.');
    const cmd = buildCommand(profile);
    const passwordQueue = buildPasswordQueue(profile);
    const spec = {
      ...resolveSpawn({
        shell: cmd.command, args: cmd.args, env: cmd.env || {},
        cols: size(options.cols, 80, 500), rows: size(options.rows, 24, 200),
        _cleanupFiles: cmd._cleanupFiles || [],
      }, { platform, env, log }),
      passwordQueue,
    };
    const id = sessions.create(c.owner, spec);
    ptyOwner.set(id, c.email);
    log(`[web] ${c.email} opened pty:${id} for profile "${profile.name}"`);
    return {
      id,
      debugCmd: redactSecrets(displayCommand(spec.shell, spec.args)),
      authPending: passwordQueue.length > 0,
    };
  }

  const own = (fn) => (c, [arg = {}]) => (mine(c, arg.id) ? (fn(Number(arg.id), arg), true) : false);

  const handlers = {
    'renderer:ready': () => null,
    'settings:load': (c) => store.loadJSON(c.email, 'settings', {}),
    'settings:save': (c, [s]) => { store.saveJSON(c.email, 'settings', s || {}); return true; },
    'profiles:load': (c) => store.loadProfiles(c.email),
    'profiles:save': (c, [list]) => { store.saveProfiles(c.email, list); return true; },
    // The browser picks and saves the files itself (web-preload.js); these reuse
    // the desktop's SSH config converters. Pure: nothing is stored here.
    'profiles:parse-ssh-config': (c, [text]) => (typeof text === 'string' ? parseSSHConfig(text) : []),
    'profiles:to-ssh-config': (c, [list]) => profilesToSSHConfig(Array.isArray(list) ? list : []),
    'session:load': (c) => store.loadJSON(c.email, 'session', null),
    'session:save-sync': (c, [data]) => { store.saveJSON(c.email, 'session', data === undefined ? null : data); return true; },
    'session:clear': (c) => { store.saveJSON(c.email, 'session', null); return true; },
    // The desktop renderer asks for the command and sends it back to
    // terminal:create. Here the server builds it at create time from the stored
    // profile, so this only tells the renderer that a connection will be made.
    'connection:connect': () => ({ command: 'ssh', args: [], env: {}, _cleanupFiles: [] }),
    'terminal:create': (c, [options = {}]) => create(c, options || {}),
    'terminal:input': own((id, a) => sessions.input(id, String(a.data ?? ''))),
    'terminal:resize': own((id, a) => sessions.resize(id, size(a.cols, 80, 500), size(a.rows, 24, 200))),
    'terminal:kill': own((id) => sessions.kill(id)),
    'terminal:release': own((id) => sessions.release(id)),
    'terminal:auth-done': own((id) => sessions.endAuth(id)),
    'terminal:adopt': (c, [id]) => (mine(c, id)
      ? sessions.adopt(c.owner, Number(id))
      : { success: false, lostOutput: false, authPending: false }),
  };

  async function handle(c, channel, args) {
    const fn = handlers[channel];
    if (!fn) return null;
    return fn(c, Array.isArray(args) ? args : []);
  }

  /** The browser went away: its terminals go with it, like closing a desktop window. */
  function close(c) {
    sessions.closeOwner(c.id);
    for (const id of ptyOwner.keys()) if (!sessions.terminals.has(id)) ptyOwner.delete(id);
  }

  return { handle, close };
}

module.exports = { createRpc };
