'use strict';
/**
 * session-manager.js — PTY sessions without Electron.
 *
 * These drive the real module with fake PTYs and fake owners, so they check what
 * happens rather than how the source is spelled. They replace source-text checks
 * that pinned this logic inside main.js before it was extracted (window close
 * scoping, the tear-off hold, adopt replay, locale and login-shell defaults,
 * command-echo quoting). An owner is anything with { id, send, isDestroyed }: an
 * Electron webContents today, a WebSocket connection in the Pi daemon later.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { createHandoff } = require('../../src/main/pty-handoff');
const {
  createSessionManager, resolveSpawn, quoteForDisplay, displayCommand, armPasswords,
} = require('../../src/main/session-manager');

function fakePty(pid) {
  const dataCbs = [];
  const exitCbs = [];
  return {
    pid, written: [], resized: null, killed: false,
    onData(cb) { dataCbs.push(cb); },
    onExit(cb) { exitCbs.push(cb); },
    write(d) { this.written.push(d); },
    resize(c, r) { this.resized = [c, r]; },
    kill() { this.killed = true; },
    emit(d) { dataCbs.forEach((cb) => cb(d)); },
    exit(exitCode = 0, signal) { exitCbs.forEach((cb) => cb({ exitCode, signal })); },
  };
}

function fakeOwner(id) {
  let dead = false;
  const sent = [];
  return {
    // A real webContents throws on any read once its window has closed.
    get id() { if (dead) throw new Error('Object has been destroyed'); return id; },
    sent,
    send(channel, payload) { sent.push([channel, payload]); },
    isDestroyed: () => dead,
    destroy() { dead = true; },
  };
}

const output = (owner) => owner.sent
  .filter(([channel]) => channel === 'terminal:data')
  .map(([, p]) => p.data).join('');

const SPEC = Object.freeze({
  shell: '/bin/sh', args: [], cwd: '/', env: {}, cols: 80, rows: 24,
  requestedCwd: '(default)', custom: false,
  fallbackShell: '/bin/sh', fallbackArgs: [], fallbackCwd: '/', cleanupFiles: [],
});

function setup(opts = {}) {
  const ptys = [];
  const spawn = jest.fn(() => { const p = fakePty(100 + ptys.length); ptys.push(p); return p; });
  const sessions = createSessionManager({ spawn, ...opts });
  return { sessions, ptys, spawn };
}

describe('output goes only to the window that owns the terminal', () => {
  test('two windows, two terminals: each sees only its own output', () => {
    const { sessions, ptys } = setup();
    const a = fakeOwner(1);
    const b = fakeOwner(2);
    sessions.create(a, SPEC);
    sessions.create(b, SPEC);
    ptys[0].emit('from-a');
    ptys[1].emit('from-b');
    expect(output(a)).toBe('from-a');
    expect(output(b)).toBe('from-b');
  });

  test('a closed window is not sent anything', () => {
    const { sessions, ptys } = setup();
    const a = fakeOwner(1);
    sessions.create(a, SPEC);
    a.destroy();
    expect(() => ptys[0].emit('late')).not.toThrow();
    expect(a.sent).toHaveLength(0);
  });
});

describe('when a terminal exits', () => {
  test('its window is told, it leaves the session map, and its temp files go', () => {
    const tmp = path.join(os.tmpdir(), `session-manager-test-${process.pid}`);
    fs.writeFileSync(tmp, 'askpass');
    const { sessions, ptys } = setup();
    const a = fakeOwner(1);
    const id = sessions.create(a, { ...SPEC, cleanupFiles: [tmp] });
    ptys[0].exit(3, 'SIGHUP');
    expect(a.sent).toContainEqual(['terminal:exit', { id, exitCode: 3, signal: 'SIGHUP' }]);
    expect(sessions.terminals.has(id)).toBe(false);
    expect(fs.existsSync(tmp)).toBe(false);
  });
});

describe('spawn falls back when the chosen shell cannot start', () => {
  test('the fallback shell, args and cwd are used and the session still registers', () => {
    const ptys = [];
    const spawn = jest.fn((shell) => {
      if (shell === '/no/such/shell') throw new Error('ENOENT');
      const p = fakePty(200); ptys.push(p); return p;
    });
    const sessions = createSessionManager({ spawn });
    const id = sessions.create(fakeOwner(1), {
      ...SPEC, shell: '/no/such/shell', args: ['-l'], cwd: '/tmp',
      fallbackShell: '/bin/sh', fallbackArgs: ['-l'], fallbackCwd: '/',
    });
    expect(spawn).toHaveBeenLastCalledWith('/bin/sh', ['-l'], expect.objectContaining({ cwd: '/' }));
    expect(sessions.terminals.get(id)).toBe(ptys[0]);
  });
});

describe('tab tear-off: release, hold, adopt', () => {
  test('output while released is held, then replayed to the adopting window', () => {
    const { sessions, ptys } = setup();
    const oldWin = fakeOwner(1);
    const newWin = fakeOwner(2);
    const id = sessions.create(oldWin, SPEC);
    sessions.release(id);
    ptys[0].emit('held-1');
    ptys[0].emit('held-2');
    expect(output(oldWin)).toBe('');
    expect(sessions.adopt(newWin, id)).toEqual({ success: true, lostOutput: false, authPending: false });
    ptys[0].emit('+live');
    expect(output(newWin)).toBe('held-1held-2+live');
    expect(output(oldWin)).toBe('');
  });

  test('the adopting window learns when held output had to be dropped', () => {
    const { sessions, ptys } = setup({ handoff: createHandoff({ maxBytes: 4 }) });
    const id = sessions.create(fakeOwner(1), SPEC);
    sessions.release(id);
    ptys[0].emit('fills the hold'); // kept: the cap is checked before each chunk
    ptys[0].emit('dropped');        // arrives after the cap — swallowed, flagged
    expect(sessions.adopt(fakeOwner(2), id).lostOutput).toBe(true);
  });

  test('adopting a terminal that already exited fails cleanly', () => {
    const { sessions, ptys } = setup();
    const id = sessions.create(fakeOwner(1), SPEC);
    sessions.release(id);
    ptys[0].exit(0);
    expect(sessions.adopt(fakeOwner(2), id)).toEqual({ success: false, lostOutput: false, authPending: false });
  });

  test('an exit mid-tear-off leaves nothing held', () => {
    const handoff = createHandoff();
    const { sessions, ptys } = setup({ handoff });
    const id = sessions.create(fakeOwner(1), SPEC);
    sessions.release(id);
    ptys[0].emit('held');
    ptys[0].exit(0);
    expect(handoff.pending()).toEqual([]);
  });

  test('a released terminal belongs to no window, so closing the old one spares it', () => {
    const { sessions, ptys } = setup();
    const id = sessions.create(fakeOwner(1), SPEC);
    sessions.release(id);
    sessions.closeOwner(1);
    expect(ptys[0].killed).toBe(false);
    expect(sessions.terminals.has(id)).toBe(true);
  });
});

describe('window close and app quit', () => {
  test('closing a window kills only that window\'s terminals', () => {
    const { sessions, ptys } = setup();
    sessions.create(fakeOwner(1), SPEC);
    const keep = sessions.create(fakeOwner(2), SPEC);
    sessions.closeOwner(1);
    expect(ptys[0].killed).toBe(true);
    expect(ptys[1].killed).toBe(false);
    expect([...sessions.terminals.keys()]).toEqual([keep]);
  });

  test('close is matched by the id recorded at creation, since a closed window is unreadable', () => {
    const { sessions, ptys } = setup();
    const win = fakeOwner(7);
    sessions.create(win, SPEC);
    win.destroy();
    sessions.closeOwner(7);
    expect(ptys[0].killed).toBe(true);
  });

  test('ownership follows adoption: the new window\'s close reaps it, the old one\'s does not', () => {
    const { sessions, ptys } = setup();
    const id = sessions.create(fakeOwner(1), SPEC);
    sessions.release(id);
    sessions.adopt(fakeOwner(2), id);
    sessions.closeOwner(1);
    expect(ptys[0].killed).toBe(false);
    sessions.closeOwner(2);
    expect(ptys[0].killed).toBe(true);
  });

  test('quit kills every terminal, owned or mid-tear-off', () => {
    const { sessions, ptys } = setup();
    sessions.create(fakeOwner(1), SPEC);
    const released = sessions.create(fakeOwner(2), SPEC);
    sessions.release(released);
    sessions.killAll();
    expect(ptys.every((p) => p.killed)).toBe(true);
    expect(sessions.terminals.size).toBe(0);
  });
});

describe('input, resize, kill', () => {
  test('keystrokes and resizes reach the PTY; a resize error is swallowed', () => {
    const { sessions, ptys } = setup();
    const id = sessions.create(fakeOwner(1), SPEC);
    sessions.input(id, 'ls\r');
    sessions.resize(id, 120, 40);
    expect(ptys[0].written).toEqual(['ls\r']);
    expect(ptys[0].resized).toEqual([120, 40]);
    ptys[0].resize = () => { throw new Error('EBADF'); };
    expect(() => sessions.resize(id, 1, 1)).not.toThrow();
  });

  test('kill stops the PTY and drops it; unknown ids are ignored', () => {
    const { sessions, ptys } = setup();
    const id = sessions.create(fakeOwner(1), SPEC);
    sessions.kill(id);
    expect(ptys[0].killed).toBe(true);
    expect(sessions.terminals.has(id)).toBe(false);
    expect(() => { sessions.kill(999); sessions.input(999, 'x'); sessions.resize(999, 1, 1); }).not.toThrow();
  });

  test('windows and MCP sessions share one id space', () => {
    const { sessions } = setup();
    const mcpId = sessions.nextId();
    expect(sessions.create(fakeOwner(1), SPEC)).toBe(mcpId + 1);
  });
});

describe('resolveSpawn: what a new local terminal runs, where, with which env', () => {
  const unix = (over = {}) => ({
    isWindows: () => false, resolveCommand: (c) => c,
    findShell: () => '/bin/zsh', loginShellArgs: () => ['-l'], ...over,
  });

  test('defaults to the login shell; explicit args win', () => {
    expect(resolveSpawn({}, { platform: unix(), env: { HOME: '/' } })).toMatchObject({ shell: '/bin/zsh', args: ['-l'], custom: false });
    expect(resolveSpawn({ shell: '/bin/bash', args: [] }, { platform: unix(), env: { HOME: '/' } })).toMatchObject({ shell: '/bin/bash', args: [], custom: true });
  });

  test('a file path as cwd becomes its folder; an unusable cwd falls back to HOME', () => {
    const home = os.tmpdir();
    const file = path.join(home, `session-manager-cwd-${process.pid}`);
    fs.writeFileSync(file, '');
    try {
      expect(resolveSpawn({ cwd: file }, { platform: unix(), env: { HOME: home } }).cwd).toBe(home);
      expect(resolveSpawn({ cwd: '/no/such/dir' }, { platform: unix(), env: { HOME: home } }).cwd).toBe(home);
    } finally { fs.rmSync(file, { force: true }); }
  });

  test('sets TERM and a UTF-8 locale without overriding the user\'s own', () => {
    const fresh = resolveSpawn({}, { platform: unix(), env: { HOME: '/' } }).env;
    expect(fresh).toMatchObject({ TERM: 'xterm-256color', COLORTERM: 'truecolor', LANG: 'en_US.UTF-8', LC_ALL: 'en_US.UTF-8' });
    const mine = resolveSpawn({}, { platform: unix(), env: { HOME: '/', LANG: 'de_DE.UTF-8', LC_ALL: 'C.UTF-8' } }).env;
    expect(mine).toMatchObject({ LANG: 'de_DE.UTF-8', LC_ALL: 'C.UTF-8' });
  });

  test('never lets ssh pop a GUI password dialog', () => {
    const env = resolveSpawn({ env: { SSH_ASKPASS: '/x', SSH_ASKPASS_REQUIRE: 'force' } },
      { platform: unix(), env: { HOME: '/' } }).env;
    expect(env.SSH_ASKPASS).toBeUndefined();
    expect(env.SSH_ASKPASS_REQUIRE).toBeUndefined();
  });

  test('Windows: no locale injection, cmd.exe fallback with no args', () => {
    const win = unix({ isWindows: () => true, loginShellArgs: () => [] });
    const spec = resolveSpawn({}, { platform: win, env: { HOME: '/', COMSPEC: 'C:\\cmd.exe', USERPROFILE: '/' } });
    expect(spec.env.LANG).toBeUndefined();
    expect(spec).toMatchObject({ fallbackShell: 'C:\\cmd.exe', fallbackArgs: [], fallbackCwd: '/' });
  });

  test('Unix fallback is /bin/sh with the same args, in /', () => {
    expect(resolveSpawn({}, { platform: unix(), env: { HOME: '/' } }))
      .toMatchObject({ fallbackShell: '/bin/sh', fallbackArgs: ['-l'], fallbackCwd: '/' });
  });
});

describe('password auto-typing happens in main, and always disarms', () => {
  // Main types saved passwords so a browser renderer never has to hold them.
  // The danger to guard against: a queue left armed types a stored password
  // into the shell the next time any output says "password".
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  const JUMP = { who: 'pi@192.168.1.68', password: 'JUMPPW', kind: 'proxy' };
  const TARGET = { who: 'root@192.168.2.150', password: 'TARGETPW', kind: 'target' };

  function armed(queue, opts = {}) {
    const term = fakePty(1);
    const done = jest.fn();
    const auth = armPasswords(term, queue, { onDone: done, ...opts });
    return { term, auth, done };
  }

  test('each prompt gets its own host\'s password, after ssh has turned echo off', () => {
    const { term, auth } = armed([JUMP, TARGET]);
    auth.feed("pi@192.168.1.68's password: ");
    expect(term.written).toEqual([]);
    jest.advanceTimersByTime(300);
    auth.feed("\r\nroot@192.168.2.150's password: ");
    jest.advanceTimersByTime(300);
    expect(term.written).toEqual(['JUMPPW\r', 'TARGETPW\r']);
  });

  test('when sshpass answered the jump hop, only the target is typed and it disarms', () => {
    const { term, auth, done } = armed([JUMP, TARGET]);
    auth.feed("root@192.168.2.150's password: ");
    jest.advanceTimersByTime(300);
    auth.feed('passwd: password updated successfully\r\n# grep -r password /etc\r\n');
    jest.advanceTimersByTime(1000);
    expect(term.written).toEqual(['TARGETPW\r']);
    expect(term.written.join('')).not.toContain('JUMPPW');
    expect(done).toHaveBeenCalledTimes(1);
    expect(done).toHaveBeenCalledWith('answered');
    expect(auth.pending).toBe(false);
  });

  test('disarming ends it: a key login that never prompted cannot leak the password later', () => {
    const { term, auth, done } = armed([TARGET]);
    auth.end();
    auth.feed("root@192.168.2.150's password: passwd: password updated\r\n");
    jest.advanceTimersByTime(1000);
    expect(term.written).toEqual([]);
    expect(done).toHaveBeenCalledWith('ended');
  });

  test('a safety timeout disarms a queue nobody answered', () => {
    const { term, auth, done } = armed([TARGET], { timeoutMs: 5000 });
    jest.advanceTimersByTime(5000);
    expect(done).toHaveBeenCalledWith('timeout');
    auth.feed("root@192.168.2.150's password: ");
    jest.advanceTimersByTime(1000);
    expect(term.written).toEqual([]);
  });

  test('nothing to type means never armed, and nothing is announced', () => {
    const { auth, done } = armed([]);
    expect(auth.pending).toBe(false);
    jest.advanceTimersByTime(200000);
    expect(done).not.toHaveBeenCalled();
  });

  test('a window tab is typed for, and its window is told when authentication is over', () => {
    const { sessions, ptys } = setup();
    const win = fakeOwner(1);
    const id = sessions.create(win, { ...SPEC, passwordQueue: [TARGET] });
    ptys[0].emit("root@192.168.2.150's password: ");
    jest.advanceTimersByTime(300);
    expect(ptys[0].written).toEqual(['TARGETPW\r']);
    expect(win.sent).toContainEqual(['terminal:auth', { id, pending: false }]);
  });

  test('the window can disarm its tab when it sees the shell prompt', () => {
    const { sessions, ptys } = setup();
    const id = sessions.create(fakeOwner(1), { ...SPEC, passwordQueue: [TARGET] });
    sessions.endAuth(id);
    ptys[0].emit("root@192.168.2.150's password: ");
    jest.advanceTimersByTime(1000);
    expect(ptys[0].written).toEqual([]);
  });

  test('the password is still typed while the tab is mid-tear-off and has no window', () => {
    const { sessions, ptys } = setup();
    const id = sessions.create(fakeOwner(1), { ...SPEC, passwordQueue: [TARGET] });
    sessions.release(id);
    ptys[0].emit("root@192.168.2.150's password: ");
    jest.advanceTimersByTime(300);
    expect(ptys[0].written).toEqual(['TARGETPW\r']);
  });

  test('adopting a tab reports whether main is still authenticating it', () => {
    const { sessions, ptys } = setup();
    const id = sessions.create(fakeOwner(1), { ...SPEC, passwordQueue: [TARGET] });
    sessions.release(id);
    expect(sessions.adopt(fakeOwner(2), id).authPending).toBe(true);
    ptys[0].emit("root@192.168.2.150's password: ");
    sessions.release(id);
    expect(sessions.adopt(fakeOwner(3), id).authPending).toBe(false);
  });

  test('an exit cancels the safety timer without announcing anything', () => {
    const { sessions, ptys } = setup();
    const win = fakeOwner(1);
    sessions.create(win, { ...SPEC, passwordQueue: [TARGET] });
    ptys[0].exit(255);
    jest.advanceTimersByTime(200000);
    expect(win.sent.filter(([c]) => c === 'terminal:auth')).toHaveLength(0);
  });
});

describe('command echo quoting', () => {
  test('plain tokens stay bare; a ProxyCommand with spaces stays one shell word', () => {
    expect(quoteForDisplay('ConnectTimeout=15')).toBe('ConnectTimeout=15');
    expect(quoteForDisplay('ProxyCommand=cf access ssh --hostname %h')).toBe("'ProxyCommand=cf access ssh --hostname %h'");
    expect(displayCommand('ssh', ['-o', 'a b'])).toBe("ssh -o 'a b'");
  });
});
