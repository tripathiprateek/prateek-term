'use strict';
/**
 * Web only: the title bar says who you are signed in as (the Cloudflare Access
 * email the server sees), so two windows signed in as the same account are not
 * mistaken for two people. The server sends the identity as soon as the socket
 * opens, possibly before app.js listens, so web-preload replays the last one.
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.join(__dirname, '../../src');
const app = fs.readFileSync(path.join(root, 'renderer/js/app.js'), 'utf-8');
const html = fs.readFileSync(path.join(root, 'renderer/index.html'), 'utf-8');
const preloadSrc = fs.readFileSync(path.join(root, 'web/public/web-preload.js'), 'utf-8');

/** Run web-preload.js against a fake WebSocket; returns the API and a way to push server events. */
function loadPreload() {
  let socket;
  class FakeWS {
    constructor() { socket = this; this.readyState = 1; }
    send() {}
  }
  FakeWS.OPEN = 1;
  const window = {};
  vm.runInNewContext(preloadSrc, {
    window, WebSocket: FakeWS, location: { protocol: 'https:', host: 'term.example' },
    navigator: { userAgent: 'Mac' }, document: {}, setTimeout, URL, Blob: class {},
  });
  const push = (ch, payload) => socket.onmessage({ data: JSON.stringify({ t: 'event', ch, payload }) });
  return { api: window.terminalAPI, push };
}

test('an identity that arrived before anyone listened is replayed to a late listener', () => {
  const { api, push } = loadPreload();
  push('web:identity', { email: 'alice@x.com' });
  const seen = [];
  api.onWebIdentity((p) => seen.push(p.email));
  expect(seen).toEqual(['alice@x.com']);
  push('web:identity', { email: 'alice@x.com' });   // and later ones still arrive
  expect(seen).toEqual(['alice@x.com', 'alice@x.com']);
});

test('a listener registered first gets the identity once, not twice', () => {
  const { api, push } = loadPreload();
  const seen = [];
  api.onWebIdentity((p) => seen.push(p.email));
  push('web:identity', { email: 'bob@x.com' });
  expect(seen).toEqual(['bob@x.com']);
});

test('the title bar has a hidden identity label, filled only on the web', () => {
  expect(html).toMatch(/class="titlebar-app-name"[\s\S]{0,200}id="titlebar-identity"[^>]*class="[^"]*hidden/);
  expect(app).toMatch(/function showWebIdentity\(/);
  expect(app).toMatch(/showWebIdentity\(\)/);
  const fn = app.slice(app.indexOf('function showWebIdentity('), app.indexOf('function showWebIdentity(') + 700);
  expect(fn).toContain('isWeb');
  expect(fn).toContain('textContent');   // never innerHTML with an email
  expect(fn).toMatch(/Signed in as/);
});

test('the web title says "Prateek-Term alpha v0.0.1", not the old "vweb (Milestone 1)" placeholder', async () => {
  const { api } = loadPreload();
  expect(await api.getVersionInfo()).toEqual({ version: '0.0.1', buildNum: 'alpha', label: 'alpha v0.0.1' });
  const fn = app.slice(app.indexOf('async function showVersionInTitle('), app.indexOf('async function showVersionInTitle(') + 500);
  expect(fn).toMatch(/`Prateek-Term \$\{vInfo\.label \|\| /);
});
