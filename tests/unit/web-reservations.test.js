'use strict';
/**
 * Device reservations on the shared lab server: one person holds a device for a
 * while and nobody else may open a NEW connection to it until it is released or
 * the time runs out. The holder can extend (up to 8 h from now) or release; an
 * admin (ADMIN_EMAILS) can release anyone's. The server clock decides expiry.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createReservations, MAX_MINUTES } = require('../../src/web/reservations');

const MIN = 60 * 1000;
let base; let file; let t; let changes;
const make = (opts = {}) => createReservations(file, { now: () => t, admins: ['Boss@x.com'], onChange: (l) => changes.push(l), ...opts });

beforeEach(() => {
  base = fs.mkdtempSync(path.join(os.tmpdir(), 'resv-'));
  file = path.join(base, 'shared', 'reservations.json');
  t = 1_000_000_000_000;
  changes = [];
});
afterEach(() => fs.rmSync(base, { recursive: true, force: true }));

test('a reservation locks the device to its holder; others are refused with who and how long', () => {
  const r = make();
  r.reserve('alice@x.com', 'p1', 60);
  expect(() => r.check('alice@x.com', 'p1')).not.toThrow();
  expect(() => r.check('bob@x.com', 'p1')).toThrow('Reserved by alice@x.com for another 1 h.');
  r.reserve('alice@x.com', 'p1', 5);
  expect(() => r.check('bob@x.com', 'p1')).toThrow('for another 1 h 5 min.');
  expect(() => r.check('bob@x.com', 'p2')).not.toThrow();   // unreserved devices stay open to all
  expect(() => r.reserve('bob@x.com', 'p1', 30)).toThrow(/Reserved by alice@x.com/);
});

test('it ends on its own when the time runs out', () => {
  const r = make();
  r.reserve('alice@x.com', 'p1', 30);
  t += 29 * MIN;
  expect(() => r.check('bob@x.com', 'p1')).toThrow(/another 1 min/);
  t += 1 * MIN;
  expect(() => r.check('bob@x.com', 'p1')).not.toThrow();
  expect(r.list().items).toEqual({});
  r.reserve('bob@x.com', 'p1', 30);   // and someone else can take it
});

test('the holder extends from the current end, never past 8 hours from now', () => {
  const r = make();
  r.reserve('alice@x.com', 'p1', 60);
  r.reserve('alice@x.com', 'p1', 30);
  expect(r.list().items.p1).toEqual({ holder: 'alice@x.com', start: t, until: t + 90 * MIN });
  r.reserve('alice@x.com', 'p1', 480);
  expect(r.list().items.p1.until).toBe(t + MAX_MINUTES * MIN);
});

test('only whole minutes from 1 to 8 hours are accepted', () => {
  const r = make();
  for (const bad of [0, -5, 481, 1.5, 'x', null]) expect(() => r.reserve('a@x.com', 'p1', bad)).toThrow(/minutes/);
  expect(() => r.reserve('a@x.com', '', 30)).toThrow(/device/);
});

test('release: the holder or an admin; anyone else is refused', () => {
  const r = make();
  r.reserve('alice@x.com', 'p1', 60);
  expect(() => r.release('bob@x.com', 'p1')).toThrow(/Only alice@x.com/);
  r.release('boss@x.com', 'p1');   // admin, case-insensitive
  expect(r.list().items).toEqual({});
  r.reserve('alice@x.com', 'p1', 60);
  r.release('ALICE@x.com', 'p1');
  expect(r.list().items).toEqual({});
  expect(r.isAdmin('BOSS@X.COM')).toBe(true);
  expect(r.isAdmin('alice@x.com')).toBe(false);
});

test('every change is announced with the new list and the server time', () => {
  const r = make();
  r.reserve('alice@x.com', 'p1', 60);
  r.release('alice@x.com', 'p1');
  expect(changes).toHaveLength(2);
  expect(changes[0]).toEqual({ now: t, items: { p1: { holder: 'alice@x.com', start: t, until: t + 60 * MIN } } });
  expect(changes[1].items).toEqual({});
});

test('reservations survive a restart, in a 0600 file', () => {
  make().reserve('alice@x.com', 'p1', 60);
  if (process.platform !== 'win32') expect(fs.statSync(file).mode & 0o777).toBe(0o600); // Windows has no POSIX modes
  expect(() => make().check('bob@x.com', 'p1')).toThrow(/alice@x.com/);
});
