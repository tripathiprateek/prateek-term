'use strict';
/**
 * Lab members and roles (option B: Cloudflare proves who you are, the lab's
 * member list decides what you may do).
 *
 *  - Hub admins: ADMIN_EMAILS on the server. Always admins, not removable here.
 *  - Lab admins: manage members, rename the lab, release any reservation.
 *  - Members: use the lab.
 *  - Anyone else signed in: may only see who they are and request access.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createMembers } = require('../../src/web/members');
const { createUserStore } = require('../../src/web/user-store');
const { createReservations } = require('../../src/web/reservations');
const { createLab } = require('../../src/web/lab');
const { createRpc } = require('../../src/web/rpc');
const { createAgent } = require('../../src/web/agent');

let base; let file;
const T = Date.parse('2026-11-30T10:00:00Z');
beforeEach(() => {
  base = fs.mkdtempSync(path.join(os.tmpdir(), 'web-members-'));
  file = path.join(base, 'shared', 'members.json');
});
afterEach(() => fs.rmSync(base, { recursive: true, force: true }));

const make = (opts = {}) => createMembers(file, { hubAdmins: ['Hub@X.com'], now: () => T, ...opts });

describe('the member list', () => {
  test('a new list holds only the hub admins; nobody else is a member', () => {
    const m = make();
    expect(m.me('hub@x.com')).toEqual({ email: 'hub@x.com', member: true, admin: true, hubAdmin: true, requested: false });
    expect(m.me('a@x.com')).toEqual({ email: 'a@x.com', member: false, admin: false, hubAdmin: false, requested: false });
  });

  test('an admin adds members and lab admins; emails are case-insensitive; it is kept on disk (0600)', () => {
    const m = make();
    m.add('hub@x.com', ' Alice@X.com ', 'admin');
    m.add('alice@x.com', 'bob@y.org');
    expect(m.isAdmin('ALICE@x.com')).toBe(true);
    expect(m.isMember('bob@y.org')).toBe(true);
    expect(m.isAdmin('bob@y.org')).toBe(false);
    const again = make();
    expect(again.list('hub@x.com').members).toEqual([
      { email: 'alice@x.com', role: 'admin', hubAdmin: false, addedBy: 'hub@x.com', addedAt: '2026-11-30T10:00:00.000Z' },
      { email: 'bob@y.org', role: 'member', hubAdmin: false, addedBy: 'alice@x.com', addedAt: '2026-11-30T10:00:00.000Z' },
      { email: 'hub@x.com', role: 'admin', hubAdmin: true, addedBy: 'ADMIN_EMAILS', addedAt: null },
    ]);
    if (process.platform !== 'win32') expect((fs.statSync(file).mode & 0o777).toString(8)).toBe('600'); // Windows has no POSIX modes
  });

  test('only admins manage members or see the list', () => {
    const m = make();
    m.add('hub@x.com', 'bob@y.org');
    expect(() => m.add('bob@y.org', 'eve@z.com')).toThrow(/Only a lab admin/);
    expect(() => m.list('bob@y.org')).toThrow(/Only a lab admin/);
    expect(() => m.remove('stranger@z.com', 'bob@y.org')).toThrow(/Only a lab admin/);
  });

  test('emails are checked; service tokens can be members too', () => {
    const m = make();
    expect(() => m.add('hub@x.com', 'not an email')).toThrow(/an email address/);
    expect(() => m.add('hub@x.com', 'a@b')).toThrow(/an email address/);
    expect(() => m.add('hub@x.com', 'bob@y.org', 'owner')).toThrow(/member or admin/);
    m.add('hub@x.com', 'service:abc123.access');
    expect(m.isMember('service:abc123.access')).toBe(true);
  });

  test('hub admins cannot be changed here, and the last lab admin cannot be removed or demoted', () => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify({ members: { 'owner@x.com': { role: 'admin' } } }));
    const m = createMembers(file, { now: () => T, hubAdmins: [] });
    expect(() => m.remove('owner@x.com', 'owner@x.com')).toThrow(/at least one admin/);
    expect(() => m.setRole('owner@x.com', 'owner@x.com', 'member')).toThrow(/at least one admin/);
    const h = make();
    expect(() => h.remove('hub@x.com', 'hub@x.com')).toThrow(/ADMIN_EMAILS/);
    expect(() => h.setRole('hub@x.com', 'hub@x.com', 'member')).toThrow(/ADMIN_EMAILS/);
  });

  test('removing someone tells the server, so it can close what they had open', () => {
    const removed = [];
    const m = make({ onRemoved: (e) => removed.push(e) });
    m.add('hub@x.com', 'bob@y.org');
    expect(m.remove('hub@x.com', 'BOB@y.org')).toBe(true);
    expect(m.isMember('bob@y.org')).toBe(false);
    expect(removed).toEqual(['bob@y.org']);
    expect(m.remove('hub@x.com', 'bob@y.org')).toBe(false);
  });

  test('a non-member requests access once; an admin approves (adds) or declines', () => {
    const m = make();
    m.request('eve@z.com');
    m.request('EVE@z.com');
    expect(m.me('eve@z.com').requested).toBe(true);
    expect(m.list('hub@x.com').requests).toEqual([{ email: 'eve@z.com', at: '2026-11-30T10:00:00.000Z' }]);
    m.add('hub@x.com', 'eve@z.com');
    expect(m.list('hub@x.com').requests).toEqual([]);
    expect(() => m.request('eve@z.com')).toThrow(/already a member/);
    m.request('mal@z.com');
    m.decline('hub@x.com', 'mal@z.com');
    expect(m.me('mal@z.com').requested).toBe(false);
  });

  test('a member list that cannot be read stops the server instead of starting empty', () => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, '{not json');
    expect(() => make()).toThrow(/Cannot read the member list/);
  });

  test('pending requests are capped so strangers cannot fill the file', () => {
    const m = make();
    for (let i = 0; i < 100; i++) m.request(`p${i}@z.com`);
    expect(() => m.request('late@z.com')).toThrow(/Too many pending requests/);
  });
});

describe('enforced on every page call and every agent tool', () => {
  let members; let rpc; let agent; let reservations; let killed;
  const sent = [];
  beforeEach(() => {
    sent.length = 0; killed = [];
    const store = createUserStore(base, { sharedProfiles: true });
    store.saveProfiles('hub@x.com', [{ id: 'p1', name: 'router', protocol: 'ssh', host: '10.0.0.1', aiEnabled: true }]);
    members = make();
    members.add('hub@x.com', 'bob@y.org');
    reservations = createReservations(path.join(base, 'shared', 'reservations.json'), { isAdmin: members.isAdmin });
    const lab = createLab(path.join(base, 'shared', 'lab.json'), { defaultName: "Prateek's Lab", isAdmin: members.isAdmin });
    let next = 0;
    const sessions = {
      terminals: new Map(),
      create() { const id = ++next; this.terminals.set(id, {}); return id; },
      kill(id) { killed.push(id); this.terminals.delete(id); },
      closeOwner() {}, input() {}, endAuth() {},
    };
    const deps = { sessions, store, lab, members, reservations, platform: require('../../src/main/platform'), buildCommand: () => ({ command: '/bin/true', args: [] }) };
    rpc = createRpc({ ...deps, broadcast: (ch, p) => sent.push([ch, p]) });
    agent = createAgent(deps);
  });
  const conn = (email) => ({ id: `c-${email}`, email, owner: { id: `o-${email}`, send() {}, isDestroyed: () => false } });

  test('a non-member page may only ask who it is and request access', async () => {
    const eve = conn('eve@z.com');
    await expect(rpc.handle(eve, 'profiles:load', [])).rejects.toThrow(/not a member of Prateek's Lab/);
    await expect(rpc.handle(eve, 'settings:load', [])).rejects.toThrow(/not a member/);
    await expect(rpc.handle(eve, 'terminal:create', [{ profileId: 'p1' }])).rejects.toThrow(/not a member/);
    await expect(rpc.handle(eve, 'serial:list-ports', [])).rejects.toThrow(/not a member/);
    expect(await rpc.handle(eve, 'members:me', [])).toMatchObject({ email: 'eve@z.com', member: false, labName: "Prateek's Lab" });
    expect(await rpc.handle(eve, 'members:request', [])).toBe(true);
    expect(sent).toContainEqual(['members:changed', {}]);
    expect(await rpc.handle(eve, 'renderer:ready', [])).toBe(null);
  });

  test('a member uses the lab but cannot manage members; an admin can', async () => {
    const bob = conn('bob@y.org');
    expect(await rpc.handle(bob, 'profiles:load', [])).toHaveLength(1);
    await expect(rpc.handle(bob, 'members:list', [])).rejects.toThrow(/Only a lab admin/);
    const hub = conn('hub@x.com');
    await rpc.handle(hub, 'members:add', ['carol@x.com', 'admin']);
    await rpc.handle(hub, 'members:set-role', ['carol@x.com', 'member']);
    expect((await rpc.handle(hub, 'members:list', [])).members.map((x) => [x.email, x.role]))
      .toEqual([['bob@y.org', 'member'], ['carol@x.com', 'member'], ['hub@x.com', 'admin']]);
  });

  test('a non-member agent is refused every tool except roll_call, which says why', async () => {
    await expect(agent.call('eve@z.com', 'list_profiles')).rejects.toThrow(/not a member of Prateek's Lab/);
    await expect(agent.call('eve@z.com', 'connect', { protocol: 'local' })).rejects.toThrow(/not a member/);
    expect(await agent.call('eve@z.com', 'roll_call')).toMatch(/Member: no/);
    expect(await agent.call('bob@y.org', 'roll_call')).toMatch(/Member: yes \(member\)/);
  });

  test('removing a member closes their terminals and frees their reservations', async () => {
    const bob = conn('bob@y.org');
    const { id } = await rpc.handle(bob, 'terminal:create', [{ profileId: 'p1' }]);
    await rpc.handle(bob, 'reservations:reserve', ['p1', 30]);
    // The server wires members' onRemoved to these three; here they are called directly.
    rpc.dropPerson('bob@y.org');
    agent.dropPerson('bob@y.org');
    reservations.releaseHolder('bob@y.org');
    expect(killed).toContain(id);
    expect(reservations.list().items).toEqual({});
  });
});
