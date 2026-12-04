'use strict';
/**
 * Per-person storage for the web client: profiles, settings and session live in
 * one folder per signed-in email. Saved passwords and keys are write-only from
 * the browser: they are stripped on load, kept on save when left blank, and only
 * the server (to type or use them) can read them back.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { createUserStore, SECRET_FIELDS } = require('../../src/web/user-store');

const ALICE = 'alice@example.com';
const BOB = 'bob@example.com';
const NTC = {
  id: 'p1', name: 'NTC-502', protocol: 'ssh', host: '192.168.2.110', username: 'root',
  authType: 'password', password: 'TARGETPW', proxyEnabled: true, proxyHost: '192.168.1.68',
  proxyUsername: 'pi', proxyPassword: 'JUMPPW', pemText: '-----BEGIN KEY-----',
};

let base;
let store;
beforeEach(() => {
  base = fs.mkdtempSync(path.join(os.tmpdir(), 'web-store-'));
  store = createUserStore(base);
});
afterEach(() => fs.rmSync(base, { recursive: true, force: true }));

describe('profiles are per person and secrets never go back to the browser', () => {
  test('loading strips every secret field', () => {
    store.saveProfiles(ALICE, [NTC]);
    const [p] = store.loadProfiles(ALICE);
    for (const f of SECRET_FIELDS) expect(p[f]).toBeUndefined();
    expect(p).toMatchObject({ id: 'p1', host: '192.168.2.110', proxyHost: '192.168.1.68' });
  });

  test('the server can still read the full profile to connect', () => {
    store.saveProfiles(ALICE, [NTC]);
    expect(store.getProfile(ALICE, 'p1')).toMatchObject({ password: 'TARGETPW', proxyPassword: 'JUMPPW' });
    expect(store.getProfile(ALICE, 'nope')).toBeNull();
  });

  test('saving a profile with blank secrets keeps the stored ones (the browser never had them)', () => {
    store.saveProfiles(ALICE, [NTC]);
    const fromBrowser = store.loadProfiles(ALICE).map((p) => ({ ...p, name: 'renamed', password: '' }));
    store.saveProfiles(ALICE, fromBrowser);
    expect(store.getProfile(ALICE, 'p1')).toMatchObject({ name: 'renamed', password: 'TARGETPW', proxyPassword: 'JUMPPW' });
  });

  test('a newly typed secret replaces the stored one', () => {
    store.saveProfiles(ALICE, [NTC]);
    store.saveProfiles(ALICE, [{ ...store.loadProfiles(ALICE)[0], password: 'NEWPW' }]);
    expect(store.getProfile(ALICE, 'p1').password).toBe('NEWPW');
  });

  test('a profile left out of the saved list is deleted, secrets and all', () => {
    store.saveProfiles(ALICE, [NTC]);
    store.saveProfiles(ALICE, []);
    expect(store.getProfile(ALICE, 'p1')).toBeNull();
  });

  test('people cannot see each other\'s profiles, and the email\'s case does not matter', () => {
    store.saveProfiles(ALICE, [NTC]);
    expect(store.loadProfiles(BOB)).toEqual([]);
    expect(store.getProfile(BOB, 'p1')).toBeNull();
    expect(store.loadProfiles('ALICE@Example.com')).toHaveLength(1);
  });

  test('a hostile "email" cannot reach outside the users folder', () => {
    store.saveProfiles('../../etc/x@evil', [NTC]);
    const dirs = fs.readdirSync(path.join(base, 'users'));
    expect(dirs).toHaveLength(1);
    expect(dirs[0]).toMatch(/^[0-9a-f]{16}$/);
  });

  test('folders are 0700 and files 0600', () => {
    store.saveProfiles(ALICE, [NTC]);
    const dir = path.join(base, 'users', fs.readdirSync(path.join(base, 'users'))[0]);
    if (process.platform !== 'win32') expect(fs.statSync(dir).mode & 0o777).toBe(0o700); // Windows has no POSIX modes
    if (process.platform !== 'win32') expect(fs.statSync(path.join(dir, 'connection-profiles.json')).mode & 0o777).toBe(0o600); // Windows has no POSIX modes
  });
});

describe('settings and session', () => {
  test('round-trip per person, with a fallback when nothing is saved', () => {
    expect(store.loadJSON(ALICE, 'settings', {})).toEqual({});
    store.saveJSON(ALICE, 'settings', { fontSize: 14 });
    expect(store.loadJSON(ALICE, 'settings', {})).toEqual({ fontSize: 14 });
    expect(store.loadJSON(BOB, 'settings', {})).toEqual({});
  });

  test('only known document names are accepted', () => {
    expect(() => store.saveJSON(ALICE, '../../evil', {})).toThrow();
    expect(() => store.loadJSON(ALICE, 'connection-profiles', [])).toThrow();
  });

  test('a corrupt file reads as the fallback instead of throwing', () => {
    store.saveJSON(ALICE, 'session', { tabs: [] });
    const dir = path.join(base, 'users', fs.readdirSync(path.join(base, 'users'))[0]);
    fs.writeFileSync(path.join(dir, 'session.json'), '{not json');
    expect(store.loadJSON(ALICE, 'session', null)).toBeNull();
  });
});

describe('shared lab profiles (sharedProfiles: true)', () => {
  let shared;
  beforeEach(() => { shared = createUserStore(base, { sharedProfiles: true }); });

  test('everyone reads and writes the same profile list; settings stay per person', () => {
    shared.saveProfiles(ALICE, [NTC]);
    expect(shared.loadProfiles(BOB).map((p) => p.name)).toEqual(['NTC-502']);
    expect(shared.getProfile(BOB, 'p1').password).toBe('TARGETPW');
    expect(JSON.stringify(shared.loadProfiles(BOB))).not.toMatch(/TARGETPW|JUMPPW|BEGIN KEY/);
    shared.saveJSON(ALICE, 'settings', { theme: 'a' });
    expect(shared.loadJSON(BOB, 'settings', {})).toEqual({});
    expect(fs.existsSync(path.join(base, 'shared', 'connection-profiles.json'))).toBe(true);
  });

  test('a save from a stale list keeps profiles someone else added since it loaded', () => {
    shared.saveProfiles(ALICE, [NTC]);
    const bobSaw = shared.loadProfiles(BOB);                          // Bob loads: [p1]
    shared.saveProfiles(ALICE, [...shared.loadProfiles(ALICE), { id: 'p2', name: 'new-by-alice' }]);
    // Bob renames p1 from his stale copy; he never saw p2.
    shared.saveProfiles(BOB, [{ ...bobSaw[0], name: 'renamed' }], { knownIds: bobSaw.map((p) => p.id) });
    expect(shared.loadProfiles(ALICE).map((p) => p.name)).toEqual(['renamed', 'new-by-alice']);
    expect(shared.getProfile(ALICE, 'p1').password).toBe('TARGETPW');
  });

  test('deleting still works for a profile the saver had seen', () => {
    shared.saveProfiles(ALICE, [NTC, { id: 'p2', name: 'two' }]);
    const seen = shared.loadProfiles(BOB);
    shared.saveProfiles(BOB, seen.filter((p) => p.id !== 'p1'), { knownIds: seen.map((p) => p.id) });
    expect(shared.loadProfiles(ALICE).map((p) => p.id)).toEqual(['p2']);
  });
});
