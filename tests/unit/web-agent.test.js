'use strict';
/**
 * The web server's AI-agent tools (served over MCP at mcp.<domain>): the same
 * tool names as the desktop app, acting for ONE person — their profiles (only
 * those with AI access), their sessions, their local-terminal setting.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createSessionManager } = require('../../src/main/session-manager');
const { createUserStore } = require('../../src/web/user-store');
const { createAgent } = require('../../src/web/agent');

const unix = { isWindows: () => false, resolveCommand: (c) => c, findShell: () => '/bin/sh', loginShellArgs: () => ['-l'] };

/** A PTY that behaves like a shell: prompt, echo, output, exit-code marker. */
function fakeShell({ host = 'device-1', login = 'ok' } = {}) {
  const dataCbs = []; const exitCbs = [];
  const emit = (d) => setImmediate(() => dataCbs.forEach((cb) => cb(d)));
  const pty = {
    pid: 1, written: [], killed: false,
    onData: (cb) => dataCbs.push(cb), onExit: (cb) => exitCbs.push(cb),
    resize() {}, kill() { pty.killed = true; exitCbs.forEach((cb) => cb({ exitCode: 0 })); },
    write(d) {
      pty.written.push(d);
      const m = /^(.*) ; printf '(MTERM_DONE_\w+:)%d_MTERM_END' \$\?\r$/.exec(d);
      if (!m) return;
      emit(`${d}\n`); // echo, marker with %d
      const out = m[1] === 'hostname' ? host : m[1] === 'false' ? '' : `ran: ${m[1]}`;
      emit(`${out}\r\n${m[2]}${m[1] === 'false' ? 1 : 0}_MTERM_END\r\n${host} $ `);
    },
  };
  emit(login === 'ok' ? `Welcome\r\n${host} $ ` : 'root@h: Permission denied (publickey).\r\n');
  return pty;
}

let base; let store; let spawned; let agent; let shellOpts;
beforeEach(() => {
  base = fs.mkdtempSync(path.join(os.tmpdir(), 'web-agent-'));
  store = createUserStore(base);
  store.saveProfiles('alice@x.com', [
    { id: 'a1', name: 'router', protocol: 'ssh', host: '10.0.0.1', username: 'root', aiEnabled: true, password: 'PW' },
    { id: 'a2', name: 'private-box', protocol: 'ssh', host: '10.0.0.2', username: 'root', aiEnabled: false },
    { id: 'a3', name: 'console', protocol: 'serial', serialPort: '/dev/ttyUSB0', aiEnabled: true },
  ]);
  store.saveProfiles('bob@x.com', [{ id: 'b1', name: 'router', protocol: 'ssh', host: '10.9.9.9', aiEnabled: true }]);
  spawned = []; shellOpts = {};
  const sessions = createSessionManager({
    spawn: (file, args, opts) => { const p = fakeShell(shellOpts); spawned.push({ file, args, opts, pty: p }); return p; },
    typeDelayMs: 0,
  });
  const buildCommand = (p) => ({ command: 'ssh', args: [`${p.username}@${p.host}`], env: {} });
  agent = createAgent({ sessions, store, buildCommand, platform: unix, env: { HOME: '/', PATH: '/bin' }, connectTimeoutMs: 500, localHostname: 'the-pi' });
});
afterEach(() => { agent.closeAll(); fs.rmSync(base, { recursive: true, force: true }); });

const idOf = (text) => /ID: (\S+)/.exec(text)[1];

test('list_profiles shows only profiles with AI access, for this person only', async () => {
  const text = await agent.call('alice@x.com', 'list_profiles', {});
  expect(text).toMatch(/router/);
  expect(text).toMatch(/console/);
  expect(text).not.toMatch(/private-box|10\.9\.9\.9/);
});

test('connect + run_command: output and exit code, through the stored profile', async () => {
  const opened = await agent.call('alice@x.com', 'connect', { profileName: 'router' });
  expect(opened).toMatch(/Connected to: device-1/);
  expect(spawned[0].args).toEqual(['root@10.0.0.1']);
  const id = idOf(opened);
  expect(await agent.call('alice@x.com', 'run_command', { session_id: id, command: 'uname -a' }))
    .toMatch(/Exit code: 0[\s\S]*ran: uname -a/);
  expect(await agent.call('alice@x.com', 'run_command', { session_id: id, command: 'false' })).toMatch(/Exit code: 1/);
  expect(await agent.call('alice@x.com', 'get_status', { session_id: id })).toMatch(/idle/);
});

test('a profile without AI access, a serial profile, or an unknown name cannot be opened', async () => {
  await expect(agent.call('alice@x.com', 'connect', { profileName: 'private-box' })).rejects.toThrow(/AI access/);
  await expect(agent.call('alice@x.com', 'connect', { profileName: 'console' })).rejects.toThrow(/serial/i);
  await expect(agent.call('alice@x.com', 'connect', { profileName: 'nope' })).rejects.toThrow(/No profile/);
  await expect(agent.call('alice@x.com', 'connect', { protocol: 'ssh', host: '1.2.3.4' })).rejects.toThrow(/saved profile/);
  expect(spawned).toHaveLength(0);
});

test('sessions belong to the person who opened them', async () => {
  const id = idOf(await agent.call('alice@x.com', 'connect', { profileName: 'router' }));
  for (const tool of ['run_command', 'read_output', 'send_input', 'get_status', 'disconnect']) {
    await expect(agent.call('bob@x.com', tool, { session_id: id, command: 'id', data: 'x' })).rejects.toThrow(/not found/);
  }
  expect(await agent.call('bob@x.com', 'list_sessions', {})).toMatch(/No active/);
  expect(await agent.call('alice@x.com', 'list_sessions', {})).toMatch(/router/);
});

test('local shell follows the person\'s "Allow local terminals" setting', async () => {
  expect(await agent.call('alice@x.com', 'connect', { protocol: 'local' })).toMatch(/Session opened/);
  store.saveJSON('alice@x.com', 'settings', { webLocalShell: false });
  await expect(agent.call('alice@x.com', 'connect', { protocol: 'local' })).rejects.toThrow(/turned off/);
});

test('a failed SSH login is reported and the session closed', async () => {
  shellOpts.login = 'denied';
  await expect(agent.call('alice@x.com', 'connect', { profileName: 'router' })).rejects.toThrow(/authentication failed/i);
  expect(spawned[0].pty.killed).toBe(true);
});

test('landing on the server itself instead of the device is an error, not a session', async () => {
  shellOpts.host = 'the-pi';
  await expect(agent.call('alice@x.com', 'connect', { profileName: 'router' })).rejects.toThrow(/landed on this server/);
});

test('read_output, send_input and disconnect', async () => {
  const id = idOf(await agent.call('alice@x.com', 'connect', { profileName: 'router' }));
  await agent.call('alice@x.com', 'send_input', { session_id: id, data: 'top\r' });
  expect(spawned[0].pty.written).toContain('top\r');
  expect(typeof await agent.call('alice@x.com', 'read_output', { session_id: id })).toBe('string');
  expect(await agent.call('alice@x.com', 'disconnect', { session_id: id })).toMatch(/closed/);
  expect(spawned[0].pty.killed).toBe(true);
  await expect(agent.call('alice@x.com', 'get_status', { session_id: id })).rejects.toThrow(/not found/);
});

test('a person can hold at most 10 agent sessions', async () => {
  for (let i = 0; i < 10; i++) await agent.call('alice@x.com', 'connect', { protocol: 'local' });
  await expect(agent.call('alice@x.com', 'connect', { protocol: 'local' })).rejects.toThrow(/10 sessions/);
});

test('tool list: same names as the desktop app, without the ones the server cannot do yet', () => {
  const names = agent.tools.map((t) => t.name).sort();
  expect(names).toEqual(['connect', 'disconnect', 'get_status', 'list_profiles', 'list_sessions',
    'read_output', 'release_device', 'reserve_device', 'roll_call', 'run_command', 'send_input']);
});

describe('device reservations', () => {
  const { createReservations } = require('../../src/web/reservations');
  let resv; let a;
  beforeEach(() => {
    resv = createReservations(path.join(base, 'shared', 'reservations.json'));
    // The lab server: one shared profile list.
    const shared = createUserStore(base, { sharedProfiles: true });
    shared.saveProfiles('alice@x.com', store.loadProfiles('alice@x.com'));
    const sessions = createSessionManager({ spawn: () => fakeShell(), typeDelayMs: 0 });
    a = createAgent({ sessions, store: shared, reservations: resv, buildCommand: (p) => ({ command: 'ssh', args: [p.host] }),
      platform: unix, env: { HOME: '/', PATH: '/bin' }, connectTimeoutMs: 500, localHostname: 'the-pi' });
  });
  afterEach(() => a.closeAll());

  test('reserve_device holds an AI-enabled device; another identity cannot connect to it', async () => {
    expect(await a.call('alice@x.com', 'reserve_device', { profileName: 'router', minutes: 60 })).toMatch(/Reserved 'router' for you until/);
    resv.check('alice@x.com', 'a1');
    expect(() => resv.check('service:runner.access', 'a1')).toThrow(/alice@x.com/);
    // Alice's own agent still connects.
    expect(await a.call('alice@x.com', 'connect', { profileName: 'router' })).toMatch(/Session opened/);
  });

  test('connect to a device someone else holds is refused with who and how long', async () => {
    resv.reserve('bob@x.com', 'a1', 30);
    await expect(a.call('alice@x.com', 'connect', { profileName: 'router' })).rejects.toThrow(/Reserved by bob@x.com for another 30 min/);
  });

  test('list_profiles shows who holds each device; release_device frees it', async () => {
    resv.reserve('bob@x.com', 'a1', 30);
    expect(await a.call('alice@x.com', 'list_profiles', {})).toMatch(/router .*reserved by bob@x.com, 30 min left/);
    await expect(a.call('alice@x.com', 'release_device', { profileName: 'router' })).rejects.toThrow(/Only bob@x.com/);
    expect(await a.call('bob@x.com', 'release_device', { profileName: 'router' })).toMatch(/Released 'router'/);
  });

  test('only AI-enabled profiles can be reserved by an agent; minutes default to 60', async () => {
    await expect(a.call('alice@x.com', 'reserve_device', { profileName: 'private-box' })).rejects.toThrow(/AI access/);
    await a.call('alice@x.com', 'reserve_device', { profileName: 'router' });
    const r = resv.list().items.a1;
    expect(r.until - r.start).toBe(60 * 60 * 1000);
  });
});

test('roll_call reports who the agent acts for and what it can reach', async () => {
  const text = await agent.call('alice@x.com', 'roll_call', {});
  expect(text).toMatch(/alice@x\.com/);
  expect(text).toMatch(/2 profile\(s\) with AI access/);
  expect(text).toMatch(/Local terminals: allowed/);
});

/** An agent like the one in beforeEach, with extra createAgent options. */
function makeAgent(opts = {}) {
  const sessions = createSessionManager({
    spawn: (file, args, o) => { const p = fakeShell(shellOpts); spawned.push({ file, args, opts: o, pty: p }); return p; },
    typeDelayMs: 0,
  });
  const buildCommand = (p) => ({ command: 'ssh', args: [`${p.username}@${p.host}`], env: {} });
  return createAgent({ sessions, store, buildCommand, platform: unix, env: { HOME: '/', PATH: '/bin' }, connectTimeoutMs: 500, localHostname: 'the-pi', ...opts });
}

describe('seams for lab agents', () => {
  test('idPrefix: ids are printed prefixed and accepted either way', async () => {
    const a = makeAgent({ idPrefix: 'ab12cd34:' });
    try {
      const text = await a.call('alice@x.com', 'connect', { protocol: 'local' });
      expect(text).toMatch(/ID: ab12cd34:\d+/);
      expect(text).toMatch(/session_id="ab12cd34:\d+"/);
      const id = text.match(/ID: (ab12cd34:\d+)/)[1];
      await expect(a.call('alice@x.com', 'get_status', { session_id: id })).resolves.toMatch(/^Session ab12cd34:\d+: (idle|busy|running)/);
      await expect(a.call('alice@x.com', 'get_status', { session_id: id.split(':')[1] })).resolves.toBeTruthy();
      expect(await a.call('alice@x.com', 'list_sessions', {})).toContain(`"id": "${id}"`);
      await expect(a.call('alice@x.com', 'get_status', { session_id: 'ab12cd34:999' })).rejects.toThrow(/not found/);
    } finally { a.closeAll(); }
  });

  test('internal calls answer data and are not listed as tools', async () => {
    const a = makeAgent();
    try {
      expect(await a.call('alice@x.com', '__profile_names')).toEqual(['router', 'console']);
      expect(await a.call('alice@x.com', '__session_count')).toBe(0);
      await a.call('alice@x.com', 'connect', { protocol: 'local' });
      expect(await a.call('alice@x.com', '__session_count')).toBe(1);
      expect(a.tools.map((t) => t.name)).not.toContain('__profile_names');
      expect(a.tools.map((t) => t.name)).not.toContain('__session_count');
    } finally { a.closeAll(); }
  });

  test('localShell option refuses protocol local', async () => {
    const a = makeAgent({ localShell: () => false });
    await expect(a.call('alice@x.com', 'connect', { protocol: 'local' })).rejects.toThrow(/Local terminals are turned off/);
  });
});
