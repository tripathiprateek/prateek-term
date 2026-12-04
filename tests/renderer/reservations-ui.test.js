'use strict';
/**
 * Device reservations in the sidebar (web lab only): a ring next to the AI
 * button that empties as the time runs out — green when it is yours, red with a
 * lock when someone else holds it, nothing when the device is free.
 */
const fs = require('fs');
const path = require('path');

const src = fs.readFileSync(path.join(__dirname, '../../src/renderer/js/app.js'), 'utf-8');

function extractFn(name) {
  const start = src.indexOf(`function ${name}(`);
  if (start === -1) throw new Error(`${name} not found in app.js`);
  let depth = 0; let i = start;
  for (; i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}' && --depth === 0) { i++; break; }
  }
  return src.slice(start, i);
}
// eslint-disable-next-line no-new-func
const { reservationView, reservationRingHtml } = new Function(
  // app.js's escapeHtml uses the DOM; this env has none.
  'const escapeHtml = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");\n'
  + `${extractFn('reservationView')}\n${extractFn('reservationRingHtml')}\n`
  + 'return { reservationView, reservationRingHtml };')();

const MIN = 60000;
const T = 1_000_000_000_000;
const resv = { me: 'alice@x.com', items: {
  p1: { holder: 'alice@x.com', start: T - 30 * MIN, until: T + 30 * MIN },
  p2: { holder: 'bob@x.com', start: T, until: T + 90 * MIN },
} };

test('view: whose it is, how long is left, and how much of the ring remains', () => {
  expect(reservationView(resv, 'p1', T)).toEqual({ mine: true, holder: 'alice@x.com', minsLeft: 30, fraction: 0.5, label: '30 min' });
  expect(reservationView(resv, 'p2', T)).toMatchObject({ mine: false, holder: 'bob@x.com', fraction: 1, label: '1 h 30 min' });
  expect(reservationView(resv, 'p2', T + 30 * MIN)).toMatchObject({ label: '1 h' });
});

test('view: free, expired, or no reservations at all (desktop) is null', () => {
  expect(reservationView(resv, 'p3', T)).toBeNull();
  expect(reservationView(resv, 'p1', T + 30 * MIN)).toBeNull();
  expect(reservationView(null, 'p1', T)).toBeNull();
});

test('ring: mine is plain, someone else\'s carries a lock and says who; the holder is escaped', () => {
  expect(reservationRingHtml(null)).toBe('');
  const mine = reservationRingHtml(reservationView(resv, 'p1', T));
  expect(mine).toMatch(/class="host-resv mine"/);
  expect(mine).not.toMatch(/resv-lock/);
  const theirs = reservationRingHtml({ mine: false, holder: '<b>x', minsLeft: 4, fraction: 0.1, label: '4 min' });
  expect(theirs).toMatch(/class="host-resv theirs ending"/);
  expect(theirs).toMatch(/resv-lock/);
  expect(theirs).toContain('&lt;b&gt;x');
});

test('wired in: the ring sits before the AI button, and the menu offers reserve / extend / release', () => {
  expect(src).toMatch(/host-resv-slot[\s\S]{0,200}host-ai-toggle/);
  expect(src).toMatch(/function reservationMenuItems\(/);
  expect(src).toMatch(/reservationMenuItems\(profile\)/);
  expect(src).toMatch(/initReservations\(\)/);
});
