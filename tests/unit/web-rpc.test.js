'use strict';
/**
 * The web client's dispatcher: browser calls arrive on the desktop's channel
 * names, and this is where the rules for a shared, multi-person server live.
 * The browser never chooses what runs (the stored profile does), never sees a
 * secret (redacted echo, stripped profiles), and can only touch its own PTYs.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { createSessionManager } = require('../../src/main/session-manager');
const { createUserStore } = require('../../src/web/user-store');
const { createRpc } = require('../../src/web/rpc');

const unix = { isWindows: () => false, resolveCommand: (c) => c, findShell: () => '/bin/sh', loginShellArgs: () => ['-l'] };
const PROFILE = {
  id: 'p1', name: 'NTC-502', protocol: 'ssh', host: '192.168.2.110', username: 'root',
  authType: 'password', password: 'TARGETPW',
};

function fakePty() {
  const dataCbs = []; const exitCbs = [];
  return {
    pid: 1, written: [], killed: false, resized: null,
    onData: (cb) => dataCbs.push(cb), onExit: (cb) => exitCbs.push(cb),
    write(d) { this.written.push(d); }, resize(c, r) { this.resized = [c, r]; }, kill() { this.killed = true; },
    emit: (d) => dataCbs.forEach((cb) => cb(d)),
  };
}

let base; let spawned; let rpc; let store;
function conn(email, id) {
  const sent = [];
  return { id, email, sent, owner: { id, send: (ch, p) => sent.push([ch, p]), isDestroyed: () => false } };
}

beforeEach(() => {
  base = fs.mkdtempSync(path.join(os.tmpdir(), 'web-rpc-'));
  store = createUserStore(base);
  store.saveProfiles('alice@x.com', [PROFILE]);
  store.saveProfiles('bob@x.com', [{ ...PROFILE, id: 'b1', password: 'BOBPW' }]);
  spawned = [];
  const sessions = createSessionManager({ spawn: (file, args, opts) => { const p = fakePty(); spawned.push({ file, args, opts, pty: p }); return p; } });
  // The command builder sees the STORED profile; this one embeds a secret in argv
  // the way a password jump host's ProxyCommand does (sshpass -p <password>).
  const buildCommand = (p) => ({ command: 'ssh', args: ['-o', `ProxyCommand=sshpass -p ${p.password} ssh -W %h:%p jump`, `${p.username}@${p.host}`], env: {} });
  rpc = createRpc({ sessions, store, buildCommand, platform: unix, env: { HOME: '/', PATH: '/bin' } });
});
afterEach(() => fs.rmSync(base, { recursive: true, force: true }));

describe('what runs is decided by the server, from the stored profile', () => {
  test('no profile opens the server login shell; a browser-sent shell, args or cwd are ignored', async () => {
    const alice = conn('alice@x.com', 'c1');
    const r = await rpc.handle(alice, 'terminal:create',
      [{ shell: '/bin/rm', args: ['-rf', '/'], cwd: '/Users/someone', cols: 100, rows: 40 }]);
    expect(spawned).toHaveLength(1);
    expect(spawned[0].file).toBe('/bin/sh');
    expect(spawned[0].args).toEqual(['-l']);
    expect(spawned[0].opts.cwd).toBe('/');
    expect(r.authPending).toBe(false);
    // It is the opener's PTY like any other.
    expect(await rpc.handle(conn('bob@x.com', 'c2'), 'terminal:kill', [{ id: r.id }])).toBe(false);
    expect(await rpc.handle(alice, 'terminal:kill', [{ id: r.id }])).toBe(true);
  });

  test('local terminals can be switched off per person in Settings (webLocalShell: false)', async () => {
    store.saveJSON('alice@x.com', 'settings', { webLocalShell: false });
    await expect(rpc.handle(conn('alice@x.com', 'c1'), 'terminal:create', [{}])).rejects.toThrow(/turned off in Settings/);
    expect(spawned).toHaveLength(0);
    // Bob's setting is his own: unset means on.
    await rpc.handle(conn('bob@x.com', 'c2'), 'terminal:create', [{}]);
    expect(spawned).toHaveLength(1);
  });

  test('a browser-supplied shell and args are ignored', async () => {
    const r = await rpc.handle(conn('alice@x.com', 'c1'), 'terminal:create',
      [{ profileId: 'p1', shell: '/bin/rm', args: ['-rf', '/home/pi'], cols: 90, rows: 30 }]);
    expect(r.id).toBeTruthy();
    expect(spawned[0].file).toBe('ssh');
    expect(spawned[0].args).toContain('root@192.168.2.110');
    expect(spawned[0].args).not.toContain('-rf');
    expect(spawned[0].opts).toMatchObject({ cols: 90, rows: 30 });
  });

  test('another person\'s profile id, or an unknown one, is refused', async () => {
    const alice = conn('alice@x.com', 'c1');
    await expect(rpc.handle(alice, 'terminal:create', [{ profileId: 'b1' }])).rejects.toThrow(/no saved profile/i);
    await expect(rpc.handle(alice, 'terminal:create', [{ profileId: 'zzz' }])).rejects.toThrow(/no saved profile/i);
    expect(spawned).toHaveLength(0);
  });

  test('the echoed command never carries a password, and auth is reported pending', async () => {
    const r = await rpc.handle(conn('alice@x.com', 'c1'), 'terminal:create', [{ profileId: 'p1' }]);
    expect(r.debugCmd).not.toContain('TARGETPW');
    expect(r.authPending).toBe(true);
  });

  test('connection:connect answers without any secret', async () => {
    const r = await rpc.handle(conn('alice@x.com', 'c1'), 'connection:connect', [{ ...PROFILE }]);
    expect(JSON.stringify(r)).not.toContain('TARGETPW');
    expect(r.command).toBeTruthy();
  });
});

describe('a person can only touch their own terminals', () => {
  async function aliceTerminal() {
    const alice = conn('alice@x.com', 'c1');
    const { id } = await rpc.handle(alice, 'terminal:create', [{ profileId: 'p1' }]);
    return { alice, id, pty: spawned[spawned.length - 1].pty };
  }

  test('typing, resizing, killing or adopting someone else\'s PTY does nothing', async () => {
    const { id, pty } = await aliceTerminal();
    const bob = conn('bob@x.com', 'c2');
    await rpc.handle(bob, 'terminal:input', [{ id, data: 'rm -rf ~\r' }]);
    await rpc.handle(bob, 'terminal:resize', [{ id, cols: 1, rows: 1 }]);
    await rpc.handle(bob, 'terminal:kill', [{ id }]);
    const adopted = await rpc.handle(bob, 'terminal:adopt', [id]);
    expect(pty.written).toEqual([]);
    expect(pty.resized).toBeNull();
    expect(pty.killed).toBe(false);
    expect(adopted).toMatchObject({ success: false });
  });

  test('the owner can type and resize', async () => {
    const { alice, id, pty } = await aliceTerminal();
    await rpc.handle(alice, 'terminal:input', [{ id, data: 'ls\r' }]);
    await rpc.handle(alice, 'terminal:resize', [{ id, cols: 100, rows: 40 }]);
    expect(pty.written).toEqual(['ls\r']);
    expect(pty.resized).toEqual([100, 40]);
  });

  test('closing a connection kills its terminals and nobody else\'s', async () => {
    const { alice, pty } = await aliceTerminal();
    const bob = conn('bob@x.com', 'c2');
    await rpc.handle(bob, 'terminal:create', [{ profileId: 'b1' }]);
    const bobPty = spawned[spawned.length - 1].pty;
    rpc.close(alice);
    expect(pty.killed).toBe(true);
    expect(bobPty.killed).toBe(false);
  });
});

describe('the rest of the desktop API', () => {
  test('profiles come back without secrets and save per person', async () => {
    const alice = conn('alice@x.com', 'c1');
    const list = await rpc.handle(alice, 'profiles:load', []);
    expect(JSON.stringify(list)).not.toMatch(/TARGETPW|BOBPW/);
    await rpc.handle(alice, 'profiles:save', [[{ ...list[0], name: 'renamed' }]]);
    expect(store.getProfile('alice@x.com', 'p1')).toMatchObject({ name: 'renamed', password: 'TARGETPW' });
  });

  test('settings and session round-trip per person', async () => {
    const alice = conn('alice@x.com', 'c1');
    await rpc.handle(alice, 'settings:save', [{ fontSize: 15 }]);
    expect(await rpc.handle(alice, 'settings:load', [])).toEqual({ fontSize: 15 });
    expect(await rpc.handle(conn('bob@x.com', 'c2'), 'settings:load', [])).toEqual({});
    await rpc.handle(alice, 'session:save-sync', [{ tabs: [1] }]);
    expect(await rpc.handle(alice, 'session:load', [])).toEqual({ tabs: [1] });
  });

  test('SSH config text from a browser file picker parses to profiles, and back', async () => {
    const alice = conn('alice@x.com', 'c1');
    const parsed = await rpc.handle(alice, 'profiles:parse-ssh-config', ['Host pi\n  HostName 192.168.1.183\n  User pi\n']);
    expect(parsed).toHaveLength(1);
    expect(parsed[0]).toMatchObject({ name: 'pi', host: '192.168.1.183', username: 'pi', protocol: 'ssh' });
    expect(await rpc.handle(alice, 'profiles:parse-ssh-config', [42])).toEqual([]);
    const text = await rpc.handle(alice, 'profiles:to-ssh-config', [parsed]);
    expect(text).toMatch(/Host pi\n\s+HostName 192\.168\.1\.183/);
    expect(await rpc.handle(alice, 'profiles:to-ssh-config', ['nope'])).toMatch(/No SSH profiles/);
  });

  test('a channel the web client does not implement yet answers null, not an error', async () => {
    expect(await rpc.handle(conn('alice@x.com', 'c1'), 'mcp:register', [])).toBeNull();
  });
});
