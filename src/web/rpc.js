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
const { memberHandlers } = require('./member-handlers');

const size = (n, fallback, max) => {
  const v = Math.trunc(Number(n));
  return Number.isFinite(v) && v >= 2 && v <= max ? v : fallback;
};

/**
 * What to spawn for a STORED profile (the browser and the MCP endpoint share
 * this): its command, built on the server, and the passwords to type for it.
 */
function profileSpawnSpec(profile, { buildCommand, platform, env, log, cols, rows, extraEnv = {} }) {
  const cmd = buildCommand(profile);
  return {
    ...resolveSpawn({
      shell: cmd.command, args: cmd.args, env: { ...(cmd.env || {}), ...extraEnv },
      cols, rows, _cleanupFiles: cmd._cleanupFiles || [],
    }, { platform, env, log }),
    passwordQueue: buildPasswordQueue(profile),
  };
}

/** A login shell on this server, as the service user. */
function localSpawnSpec({ platform, env, log, cols, rows, extraEnv = {} }) {
  return resolveSpawn({ cols, rows, env: extraEnv }, { platform, env, log });
}

/** Settings → General → "Allow local terminals" (web only). Unset means on. */
const localShellAllowed = (store, email) => store.loadJSON(email, 'settings', {}).webLocalShell !== false;

/**
 * @param {{reservations?: ReturnType<import('./reservations').createReservations>|null}} deps
 *   reservations: when set (the lab server), a device someone else has reserved
 *   cannot be opened; without it the reservations:* channels answer null.
 */
function createRpc({ sessions, store, buildCommand, platform, env = process.env, log = () => {}, broadcast = () => {}, reservations = null, serial = null, lab = null, members = null, localShell = (c) => localShellAllowed(store, c.email) }) {
  const ptyOwner = new Map(); // pty id -> email of the person who opened it

  const mine = (c, id) => ptyOwner.get(Number(id)) === c.email && sessions.terminals.has(Number(id));

  /**
   * A "local" tab is a login shell on this server, as the service user. Anyone
   * past Cloudflare Access may open one (the owner's decision). The browser's
   * shell/args/cwd are still ignored: its cwd is a path on the person's own computer.
   */
  function createLocal(c, options) {
    if (!localShell(c)) {
      throw new Error('Local terminals are turned off in Settings → General.');
    }
    const spec = localSpawnSpec({ platform, env, log, cols: size(options.cols, 80, 500), rows: size(options.rows, 24, 200) });
    const id = sessions.create(c.owner, spec);
    ptyOwner.set(id, c.email);
    log(`[web] ${c.email} opened pty:${id} as a local shell (${spec.shell})`);
    return { id, debugCmd: null, authPending: false };
  }

  function create(c, options) {
    if (!options.profileId) return createLocal(c, options);
    const profile = store.getProfile(c.email, options.profileId);
    if (!profile) throw new Error('No saved profile with that id for your account.');
    if (reservations) reservations.check(c.email, profile.id);
    const spec = profileSpawnSpec(profile, {
      buildCommand, platform, env, log, cols: size(options.cols, 80, 500), rows: size(options.rows, 24, 200),
    });
    const { passwordQueue } = spec;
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
    // c.knownIds: what this page last loaded, so a save from a stale list cannot
    // delete a profile someone else added meanwhile (profiles may be shared).
    'profiles:load': (c) => {
      const list = store.loadProfiles(c.email);
      c.knownIds = list.map((p) => p.id);
      return list;
    },
    'profiles:save': (c, [list]) => {
      c.knownIds = store.saveProfiles(c.email, list, c.knownIds ? { knownIds: c.knownIds } : {});
      broadcast('profiles:changed', {}, c.id);
      return true;
    },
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

  if (reservations) {
    Object.assign(handlers, {
      'reservations:list': (c) => ({ ...reservations.list(), me: String(c.email).toLowerCase(), admin: reservations.isAdmin(c.email) }),
      'reservations:reserve': (c, [profileId, minutes]) => {
        if (!store.getProfile(c.email, String(profileId))) throw new Error('No saved profile with that id.');
        reservations.reserve(c.email, String(profileId), minutes);
        log(`[web] ${c.email} reserved profile ${profileId} (+${minutes} min)`);
        return true;
      },
      'reservations:release': (c, [profileId]) => {
        const done = reservations.release(c.email, String(profileId));
        if (done) log(`[web] ${c.email} released the reservation on profile ${profileId}`);
        return done;
      },
    });
  }

  // The lab this server is (lab.js): its name, which an admin may change.
  if (lab) {
    Object.assign(handlers, {
      'lab:info': (c) => lab.info(c.email),
      'lab:rename': (c, [name]) => {
        const n = lab.rename(c.email, name);
        log(`[web] ${c.email} renamed the lab to "${n}"`);
        broadcast('lab:changed', { name: n });
        return n;
      },
    });
  }

  // Serial ports on this server (serial.js); without it these answer null.
  if (serial) {
    Object.assign(handlers, {
      'serial:list-ports': () => serial.listPorts(),
      'serial:connect': (c, [opts]) => serial.connect(c, opts || {}),
      'serial:write': (c, [a]) => serial.write(c, a || {}),
      'serial:close': (c, [a]) => serial.close(c, a || {}),
    });
  }

  // Lab members (members.js): who may use the lab, and who manages it. Any
  // change is announced so pages re-check what they may see (member-handlers.js).
  if (members) {
    Object.assign(handlers, memberHandlers({ members, labName: () => (lab ? lab.name() : null), log, broadcast }));
  }
  /** What a signed-in non-member may still do: see who they are, and ask to join. */
  const OPEN = new Set(['renderer:ready', 'members:me', 'members:request']);

  async function handle(c, channel, args) {
    if (members && !OPEN.has(channel) && !members.isMember(c.email)) {
      throw new Error(`You're not a member of ${lab ? lab.name() : 'this lab'}. Ask a lab admin to add ${c.email}.`);
    }
    const fn = handlers[channel];
    if (!fn) return null;
    return fn(c, Array.isArray(args) ? args : []);
  }

  /** Someone left the lab: close their terminals and serial ports, on every page. */
  function dropPerson(email) {
    const who = String(email).toLowerCase();
    for (const [id, owner] of ptyOwner) {
      if (String(owner).toLowerCase() === who && sessions.terminals.has(id)) sessions.kill(id);
    }
    if (serial) serial.closeEmail(who);
  }

  /** The browser went away: its terminals go with it, like closing a desktop window. */
  function close(c) {
    sessions.closeOwner(c.id);
    if (serial) serial.closeOwner(c);
    for (const id of ptyOwner.keys()) if (!sessions.terminals.has(id)) ptyOwner.delete(id);
  }

  return { handle, close, dropPerson };
}

module.exports = { createRpc, profileSpawnSpec, localSpawnSpec, localShellAllowed };
