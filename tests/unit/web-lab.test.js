'use strict';
/**
 * The lab this server is (multi-lab Phase 1): a display name an admin sets
 * ("Prateek's Lab"), shown in the web sidebar and used by agents (MCP).
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createLab } = require('../../src/web/lab');
const { createUserStore } = require('../../src/web/user-store');
const { createReservations } = require('../../src/web/reservations');
const { createRpc } = require('../../src/web/rpc');
const { createAgent } = require('../../src/web/agent');

let base; let file;
beforeEach(() => {
  base = fs.mkdtempSync(path.join(os.tmpdir(), 'web-lab-'));
  file = path.join(base, 'shared', 'lab.json');
});
afterEach(() => fs.rmSync(base, { recursive: true, force: true }));

const admin = (e) => e === 'boss@x.com';

test('unnamed, the lab has the default name; an admin renames it and it is kept', () => {
  const lab = createLab(file, { defaultName: 'Lab', isAdmin: admin });
  expect(lab.info('a@x.com')).toEqual({ name: 'Lab', admin: false });
  expect(lab.rename('boss@x.com', "  Prateek's Lab ")).toBe("Prateek's Lab");
  expect(createLab(file).info('boss@x.com').name).toBe("Prateek's Lab");
  if (process.platform !== 'win32') expect((fs.statSync(file).mode & 0o777).toString(8)).toBe('600'); // Windows has no POSIX modes
});

test('only an admin may rename; names are 1 to 60 printable characters', () => {
  const lab = createLab(file, { isAdmin: admin });
  expect(() => lab.rename('a@x.com', 'Mine')).toThrow(/Only an admin/);
  expect(() => lab.rename('boss@x.com', '   ')).toThrow(/1 to 60/);
  expect(() => lab.rename('boss@x.com', 'x'.repeat(61))).toThrow(/1 to 60/);
  expect(lab.rename('boss@x.com', 'Bench\u0007 A\n')).toBe('Bench A');
});

test('a lab name matches case- and space-insensitively', () => {
  const lab = createLab(file, { isAdmin: admin });
  lab.rename('boss@x.com', "Prateek's Lab");
  expect(lab.matches("prateek's  lab")).toBe(true);
  expect(lab.matches('Bangalore Lab')).toBe(false);
});

describe('wired into the page (rpc) and agents (MCP)', () => {
  let store; let lab; let rpc; let agent; const sent = [];
  beforeEach(() => {
    sent.length = 0;
    store = createUserStore(base, { sharedProfiles: true });
    store.saveProfiles('a@x.com', [{ id: 'p1', name: 'router', protocol: 'ssh', host: '10.0.0.1', aiEnabled: true }]);
    const reservations = createReservations(path.join(base, 'shared', 'reservations.json'), { admins: ['boss@x.com'] });
    lab = createLab(file, { defaultName: "Prateek's Lab", isAdmin: reservations.isAdmin });
    const sessions = { terminals: new Map(), closeOwner() {} };
    rpc = createRpc({ sessions, store, lab, reservations, buildCommand: () => ({}), platform: {}, broadcast: (ch, p) => sent.push([ch, p]) });
    agent = createAgent({ sessions, store, lab, reservations, buildCommand: () => ({}), platform: {} });
  });
  const conn = (email) => ({ id: email, email, owner: { send() {} } });

  test('the page reads the lab, and only an admin renames it (everyone is told)', async () => {
    expect(await rpc.handle(conn('a@x.com'), 'lab:info', [])).toEqual({ name: "Prateek's Lab", admin: false });
    await expect(rpc.handle(conn('a@x.com'), 'lab:rename', ['Mine'])).rejects.toThrow(/Only an admin/);
    expect(await rpc.handle(conn('boss@x.com'), 'lab:rename', ['Bench A'])).toBe('Bench A');
    expect(sent).toContainEqual(['lab:changed', { name: 'Bench A' }]);
  });

  test('agents see the lab in list_profiles and roll_call; a wrong lab is refused by name', async () => {
    expect(await agent.call('a@x.com', 'list_profiles')).toMatch(/^Lab: Prateek's Lab\n/);
    expect(await agent.call('a@x.com', 'roll_call')).toMatch(/Lab: Prateek's Lab/);
    await expect(agent.call('a@x.com', 'connect', { lab: 'Bangalore Lab', profileName: 'router' }))
      .rejects.toThrow(/No lab named "Bangalore Lab"\. Labs: Prateek's Lab/);
    await expect(agent.call('a@x.com', 'reserve_device', { lab: 'Bangalore Lab', profileName: 'router' }))
      .rejects.toThrow(/No lab named/);
    expect(agent.tools.find((t) => t.name === 'connect').inputSchema.properties.lab).toBeDefined();
  });
});
