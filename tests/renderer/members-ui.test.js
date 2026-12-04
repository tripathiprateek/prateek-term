'use strict';
/**
 * Lab members on the page (web only): a signed-in non-member sees a "not in the
 * lab yet" screen with Request access, before anything else loads; lab admins
 * manage members from the lab name. The server (src/web/members.js) enforces
 * all of it; this only shows it.
 */
const fs = require('fs');
const path = require('path');
const { noAccessView, memberRowsView } = require('../../src/renderer/js/members-ui');

const root = path.join(__dirname, '../../src/renderer');
const app = fs.readFileSync(path.join(root, 'js/app.js'), 'utf-8');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf-8');
const ui = fs.readFileSync(path.join(root, 'js/members-ui.js'), 'utf-8');

test('the no-access screen names the lab and the account, and offers a request once', () => {
  const v = noAccessView({ email: 'eve@z.com', labName: "Prateek's Lab", member: false, requested: false });
  expect(v.title).toBe("You're not in Prateek's Lab yet");
  expect(v.body).toMatch(/Signed in as eve@z\.com/);
  expect(v.button).toBe('Request access');
  const sent = noAccessView({ email: 'eve@z.com', labName: "Prateek's Lab", requested: true });
  expect(sent.button).toBe(null);
  expect(sent.status).toMatch(/waiting for a lab admin/);
});

test('member rows: hub admins are fixed, everyone else editable; your own row is marked', () => {
  const rows = memberRowsView({ members: [
    { email: 'alice@x.com', role: 'admin', hubAdmin: false, addedBy: 'hub@x.com', addedAt: '2026-11-30T10:00:00.000Z' },
    { email: 'hub@x.com', role: 'admin', hubAdmin: true, addedBy: 'ADMIN_EMAILS', addedAt: null },
  ] }, 'alice@x.com');
  expect(rows).toEqual([
    { email: 'alice@x.com', role: 'admin', you: true, editable: true, note: 'added by hub@x.com on 2026-11-30' },
    { email: 'hub@x.com', role: 'admin', you: false, editable: false, note: 'hub admin (ADMIN_EMAILS on the server)' },
  ]);
});

test('the access check runs before settings or profiles load, and only on the web', () => {
  const init = app.slice(app.indexOf('async function init()'));
  const gate = init.indexOf('checkLabAccess');
  expect(gate).toBeGreaterThan(-1);
  expect(gate).toBeLessThan(init.indexOf('loadSettings'));
  const labTitle = app.slice(app.indexOf('async function initLabTitle('), app.indexOf('async function init()'));
  expect(labTitle).toMatch(/await initMembersUI\(\)/);
  expect(ui).toMatch(/!api\.isWeb \|\| typeof api\.membersMe !== 'function'\) return true/);
});

test('members-ui.js loads before app.js, and emails are only ever set as text', () => {
  expect(html.indexOf('js/members-ui.js')).toBeGreaterThan(-1);
  expect(html.indexOf('js/members-ui.js')).toBeLessThan(html.indexOf('js/app.js'));
  expect(ui).not.toMatch(/innerHTML/);
});

test('Settings has a Lab tab (web only) for the lab name and members, refreshed when Settings opens', () => {
  expect(html).toMatch(/class="settings-nav-item hidden" data-tab="lab"/);
  expect(html).toMatch(/class="settings-panel" id="settings-tab-lab"/);
  expect(ui).toMatch(/async function renderLabSettings\(/);
  const fn = ui.slice(ui.indexOf('async function renderLabSettings('));
  expect(fn).toMatch(/!api\.isWeb \|\| typeof api\.membersMe !== 'function'\) \{ nav\.classList\.add\('hidden'\)/);
  const open = app.slice(app.indexOf('async function openSettings('), app.indexOf('async function openSettings(') + 4000);
  expect(open).toMatch(/renderLabSettings\(\)/);
});

// ----- Behaviour: the Members controls, driven through a small DOM stub -----

/** An element that records listeners, text, children and any innerHTML write. */
function fakeEl(tag, log) {
  const classes = new Set();
  const listeners = {};
  const el = {
    tagName: tag.toUpperCase(), children: [], style: {}, attrs: {}, value: '', type: '', disabled: false,
    _text: '',
    get textContent() { return el._text; },
    set textContent(v) { el._text = String(v); el.children = []; },
    set innerHTML(v) { log.innerHTML.push(v); },
    classList: {
      add: (c) => classes.add(c), remove: (c) => classes.delete(c), contains: (c) => classes.has(c),
      toggle: (c, on) => { if (on === undefined ? !classes.has(c) : on) classes.add(c); else classes.delete(c); },
    },
    set className(v) { classes.clear(); String(v).split(/\s+/).filter(Boolean).forEach((c) => classes.add(c)); },
    get className() { return [...classes].join(' '); },
    append: (...kids) => { el.children.push(...kids); },
    appendChild: (k) => { el.children.push(k); return k; },
    replaceChildren: (...kids) => { el.children = kids; },
    addEventListener: (ev, cb) => { (listeners[ev] = listeners[ev] || []).push(cb); },
    fire: (ev, arg = {}) => (listeners[ev] || []).map((cb) => cb({ preventDefault() {}, stopPropagation() {}, ...arg })),
    setAttribute: (k, v) => { el.attrs[k] = v; },
    querySelector: () => null, after() {}, remove() {},
  };
  return el;
}

const walk = (el, out = []) => { out.push(el); (el.children || []).forEach((k) => walk(k, out)); return out; };
const ui2 = fs.readFileSync(path.join(root, 'js/members-ui.js'), 'utf-8');
const EVIL = '<img src=x onerror=1>@x.com';

/** members-ui.js in a page with Settings → Lab, as an admin of a lab with the given list. */
function labTab(list, api = {}) {
  const log = { innerHTML: [], created: [], alerts: [], confirms: [] };
  const nav = fakeEl('button', log);
  nav.classList.add('hidden');
  const panel = fakeEl('div', log);
  const document = {
    querySelector: (sel) => (sel === '.settings-nav-item[data-tab="lab"]' ? nav : null),
    getElementById: (id) => (id === 'settings-tab-lab' ? panel : null),
    createElement: (t) => { const e = fakeEl(t, log); log.created.push(t); return e; },
  };
  const calls = [];
  const rec = (name) => jest.fn(async (...args) => { calls.push([name, ...args]); return true; });
  const terminalAPI = {
    isWeb: true,
    membersMe: async () => ({ email: 'alice@x.com', member: true, admin: true, labName: 'Bench' }),
    listMembers: async () => list,
    setMemberRole: rec('setMemberRole'), removeMember: rec('removeMember'),
    declineMember: rec('declineMember'), addMember: rec('addMember'), renameLab: rec('renameLab'),
    ...api,
  };
  let confirmAnswer = true;
  // eslint-disable-next-line no-new-func
  const mod = new Function('window', 'document', 'alert', 'confirm', 'module',
    `${ui2}\nreturn { renderLabSettings };`)(
    { terminalAPI }, document, (m) => log.alerts.push(m), (m) => { log.confirms.push(m); return confirmAnswer; }, undefined,
  );
  return {
    ...mod, nav, panel, log, calls, terminalAPI,
    answerConfirm: (v) => { confirmAnswer = v; },
    /** The members-row whose email span reads `text`. */
    row: (text) => walk(panel).find((e) => e.className === 'members-row'
      && e.children.some((k) => k.className === 'members-email' && k.textContent === text)),
  };
}
const button = (row, text) => row.children.find((k) => k.tagName === 'BUTTON' && k.textContent === text);
const flush2 = () => new Promise((r) => setImmediate(r));

const LIST = {
  members: [
    { email: 'alice@x.com', role: 'admin', hubAdmin: false, addedBy: 'hub@x.com', addedAt: '2026-11-30T10:00:00.000Z' },
    { email: 'bob@x.com', role: 'member', hubAdmin: false, addedBy: 'alice@x.com', addedAt: '2026-12-01T10:00:00.000Z' },
    { email: 'hub@x.com', role: 'admin', hubAdmin: true, addedBy: 'ADMIN_EMAILS', addedAt: null },
    { email: EVIL, role: 'member', hubAdmin: false, addedBy: 'alice@x.com', addedAt: null },
  ],
  requests: [{ email: 'carol@x.com', at: '2026-12-03T09:00:00.000Z' }],
};

test('Settings → Lab: changing a row\'s role calls setMemberRole with that row\'s email and the new role', async () => {
  const t = labTab(LIST);
  await t.renderLabSettings();
  expect(t.nav.classList.contains('hidden')).toBe(false);
  const select = t.row('bob@x.com').children.find((k) => k.tagName === 'SELECT');
  expect(select.value).toBe('member');
  select.value = 'admin';
  select.fire('change');
  await flush2();
  expect(t.calls).toEqual([['setMemberRole', 'bob@x.com', 'admin']]);
  // A hub admin's row has no controls at all.
  const hub = t.row('hub@x.com');
  expect(hub.children.some((k) => k.tagName === 'SELECT' || k.tagName === 'BUTTON')).toBe(false);
  // Your own row is marked, and still uses your plain email for its actions.
  const mine = t.row('alice@x.com (you)');
  const own = mine.children.find((k) => k.tagName === 'SELECT');
  own.value = 'member';
  own.fire('change');
  await flush2();
  expect(t.calls[1]).toEqual(['setMemberRole', 'alice@x.com', 'member']);
});

test('Remove asks first and calls removeMember with the row\'s email; a "no" calls nothing', async () => {
  const t = labTab(LIST);
  await t.renderLabSettings();
  const remove = button(t.row('bob@x.com'), 'Remove');
  t.answerConfirm(false);
  remove.fire('click');
  await flush2();
  expect(t.calls).toEqual([]);
  expect(t.log.confirms).toEqual(['Remove bob@x.com from the lab? Their open terminals close and their reservations are released.']);
  t.answerConfirm(true);
  remove.fire('click');
  await flush2();
  expect(t.calls).toEqual([['removeMember', 'bob@x.com']]);
});

test('Approve and Decline on a request call addMember / declineMember with the requester\'s email', async () => {
  const t = labTab(LIST);
  await t.renderLabSettings();
  const req = t.row('carol@x.com');
  button(req, 'Decline').fire('click');
  await flush2();
  expect(t.calls).toEqual([['declineMember', 'carol@x.com']]);
  button(req, 'Approve').fire('click');
  await flush2();
  expect(t.calls[1]).toEqual(['addMember', 'carol@x.com', 'member']);
});

test('a refused change is shown to the admin (alert), not swallowed', async () => {
  const t = labTab(LIST, { removeMember: async () => { throw new Error('A lab always keeps at least one admin.'); } });
  await t.renderLabSettings();
  button(t.row('bob@x.com'), 'Remove').fire('click');
  await flush2();
  expect(t.log.alerts).toEqual(['A lab always keeps at least one admin.']);
});

test('an email containing markup stays text: set via textContent, no element made from it, no innerHTML', async () => {
  const t = labTab({ ...LIST, requests: [{ email: `req${EVIL}`, at: '2026-12-03T09:00:00.000Z' }] });
  await t.renderLabSettings();
  const row = t.row(EVIL);
  expect(row).toBeDefined();
  const span = row.children.find((k) => k.className === 'members-email');
  expect(span.textContent).toBe(EVIL);
  expect(span.children).toEqual([]);
  expect(t.row(`req${EVIL}`)).toBeDefined();
  expect(t.log.created).not.toContain('img');
  expect(t.log.innerHTML).toEqual([]);
  // And its controls still act on the exact string.
  button(row, 'Remove').fire('click');
  await flush2();
  expect(t.calls).toEqual([['removeMember', EVIL]]);
  expect(t.log.confirms[0]).toContain(EVIL);
});

test('a non-admin member sees no member controls in Settings → Lab', async () => {
  const t = labTab(LIST, { membersMe: async () => ({ email: 'bob@x.com', member: true, admin: false, labName: 'Bench' }) });
  t.terminalAPI.listMembers = jest.fn(async () => LIST);
  await t.renderLabSettings();
  expect(t.nav.classList.contains('hidden')).toBe(false);
  expect(t.terminalAPI.listMembers).not.toHaveBeenCalled();
  expect(walk(t.panel).some((e) => e.className === 'members-row')).toBe(false);
});
