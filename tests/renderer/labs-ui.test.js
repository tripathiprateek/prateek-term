'use strict';
/**
 * Labs on the page (web, multi-lab): the lab title is a switcher when you
 * belong to more than one lab; hub admins get Settings → Labs (add a lab and
 * see its install command once, rotate a key, remove a lab); an offline lab
 * shows why it has no devices; and a profile list from a lab you just left
 * never renders under the next one. The hub (src/web/hub-rpc.js) enforces all
 * of it; this only shows it.
 */
const fs = require('fs');
const path = require('path');
const labsUi = require('../../src/renderer/js/labs-ui');
const membersUi = require('../../src/renderer/js/members-ui');

const root = path.join(__dirname, '../../src/renderer');
const app = fs.readFileSync(path.join(root, 'js/app.js'), 'utf-8');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf-8');
const ui = fs.readFileSync(path.join(root, 'js/labs-ui.js'), 'utf-8');
const preload = fs.readFileSync(path.join(__dirname, '../../src/web/public/web-preload.js'), 'utf-8');

const HOUR = 3600 * 1000;
const NOW = Date.parse('2026-12-02T12:00:00.000Z');
const LIST = [
  { id: 'local', name: "Prateek's Lab", owner: null, online: true, lastSeen: null, admin: true, agentVersion: null, refused: null },
  { id: 'bbbbbbbb', name: "Bob's Bench", owner: 'bob@x.com', online: true, lastSeen: '2026-12-02T11:59:00.000Z', admin: false, agentVersion: '0.1.0', refused: null },
  { id: 'dddddddd', name: 'Delhi Rack', owner: 'ana@x.com', online: false, lastSeen: new Date(NOW - 2 * HOUR).toISOString(), admin: false, agentVersion: '0.1.0', refused: null },
  { id: 'oooooooo', name: 'Old Pi', owner: 'ana@x.com', online: false, lastSeen: null, admin: false, agentVersion: '9.0.0', refused: 'protocol' },
];

const flush = () => new Promise((r) => setImmediate(r));
function deferred() {
  let resolve; let reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

/** A tiny element with what renderLabsSettings / renderNoAccess touch. */
function fakeEl(tag = 'div') {
  const classes = new Set();
  const el = {
    tagName: tag, children: [], style: {}, attrs: {}, textContent: '', value: '',
    classList: {
      add: (c) => classes.add(c), remove: (c) => classes.delete(c), contains: (c) => classes.has(c),
      toggle: (c, on) => { if (on === undefined ? !classes.has(c) : on) classes.add(c); else classes.delete(c); },
    },
    set className(v) { classes.clear(); String(v).split(/\s+/).filter(Boolean).forEach((c) => classes.add(c)); },
    get className() { return [...classes].join(' '); },
    append: (...kids) => { el.children.push(...kids); },
    appendChild: (k) => { el.children.push(k); return k; },
    replaceChildren: (...kids) => { el.children = kids; },
    addEventListener() {}, setAttribute: (k, v) => { el.attrs[k] = v; }, querySelector: () => null,
    after() {}, before() {}, remove() {},
  };
  return el;
}

afterEach(() => { delete global.window; delete global.document; });

test('labSwitcherView marks the selected lab and online state, and says why a lab is offline', () => {
  const fmt = (ms) => `T${ms}`;
  expect(labsUi.labSwitcherView(LIST, 'bbbbbbbb', fmt)).toEqual([
    { id: 'local', name: "Prateek's Lab", online: true, selected: false, note: '' },
    { id: 'bbbbbbbb', name: "Bob's Bench", online: true, selected: true, note: '' },
    { id: 'dddddddd', name: 'Delhi Rack', online: false, selected: false, note: `offline since T${NOW - 2 * HOUR}` },
    { id: 'oooooooo', name: 'Old Pi', online: false, selected: false, note: 'agent too old/new' },
  ]);
  expect(labsUi.labSwitcherView([{ ...LIST[2], lastSeen: null }], 'local', fmt)[0].note).toBe('not connected yet');
  expect(labsUi.labSwitcherView([], 'local')).toEqual([]);
  // The note is visible text in the menu row, not only a tooltip.
  expect(ui).toMatch(/labsEl\('span', 'lab-switcher-note', row\.note\)/);
});

test('labsTableView shows "offline 2h" and "agent too old/new"', () => {
  const rows = labsUi.labsTableView(LIST, NOW);
  expect(rows).toEqual([
    { id: 'local', name: "Prateek's Lab", owner: '(this hub)', status: 'online', agent: '—' },
    { id: 'bbbbbbbb', name: "Bob's Bench", owner: 'bob@x.com', status: 'online', agent: '0.1.0' },
    { id: 'dddddddd', name: 'Delhi Rack', owner: 'ana@x.com', status: 'offline 2h', agent: '0.1.0' },
    { id: 'oooooooo', name: 'Old Pi', owner: 'ana@x.com', status: 'agent too old/new', agent: '9.0.0' },
  ]);
  const ago = (ms) => labsUi.labsTableView([{ ...LIST[2], lastSeen: new Date(NOW - ms).toISOString() }], NOW)[0].status;
  expect(ago(5 * 60 * 1000)).toBe('offline 5m');
  expect(ago(10 * 1000)).toBe('offline 1m');
  expect(ago(3 * 24 * HOUR)).toBe('offline 3d');
  expect(labsUi.labsTableView([{ ...LIST[2], lastSeen: null }], NOW)[0].status).toBe('offline');
});

test('labs-ui.js never uses innerHTML and loads before app.js', () => {
  expect(ui).not.toMatch(/innerHTML/);
  const at = html.indexOf('<script src="js/labs-ui.js"></script>');
  expect(at).toBeGreaterThan(html.indexOf('<script src="js/members-ui.js"></script>'));
  expect(at).toBeLessThan(html.indexOf('<script src="js/app.js"></script>'));
  // The one call from app.js, made inside initLabTitle (init() stays short).
  const labTitle = app.slice(app.indexOf('async function initLabTitle('), app.indexOf('async function init()'));
  expect(labTitle).toMatch(/typeof initLabsUI === 'function'\) await initLabsUI\(/);
  expect(app.slice(app.indexOf('async function init()')).slice(0, 3000)).not.toMatch(/initLabsUI/);
  // The browser reaches the hub's labs:* channels through the preload.
  for (const [fn, ch] of [['labsList', 'labs:list'], ['labsSelect', 'labs:select'], ['labsCreate', 'labs:create'],
    ['labsRotateKey', 'labs:rotate-key'], ['labsRemove', 'labs:remove']]) {
    expect(preload).toMatch(new RegExp(`${fn}: \\([^)]*\\) => invoke\\('${ch}'`));
  }
  expect(preload).toMatch(/onLabsChanged: on\('labs:changed'\)/);
  expect(preload).toMatch(/labsCreate: \(name, owner\) => invoke\('labs:create', \[\{ name, owner \}\]\)/);
});

test('the gate passes on anyLab, not only membership of the selected lab', async () => {
  const body = fakeEl('body');
  global.document = { getElementById: () => null, createElement: (t) => fakeEl(t), body };
  const listen = [];
  const api = (me) => ({ isWeb: true, membersMe: async () => me, onMembersChanged: (cb) => listen.push(cb) });

  global.window = { terminalAPI: api({ email: 'b@x.com', member: false, anyLab: true, labName: 'Lab A' }) };
  expect(await membersUi.checkLabAccess()).toBe(true);
  expect(body.children).toHaveLength(0);

  global.window = { terminalAPI: api({ email: 'b@x.com', member: true, anyLab: true }) };
  expect(await membersUi.checkLabAccess()).toBe(true);

  global.window = { terminalAPI: api({ email: 'e@x.com', member: false, anyLab: false, labName: 'Lab A' }) };
  expect(await membersUi.checkLabAccess()).toBe(false);
  expect(body.children).toHaveLength(1);            // the no-access screen
  expect(listen).toHaveLength(1);                   // and it waits to be let in
});

function settingsDom() {
  const nav = fakeEl('button');
  nav.classList.add('hidden');
  const panel = fakeEl('div');
  global.document = {
    querySelector: (sel) => (sel === '.settings-nav-item[data-tab="labs"]' ? nav : null),
    getElementById: (id) => (id === 'settings-tab-labs' ? panel : null),
    createElement: (t) => fakeEl(t),
  };
  return { nav, panel };
}

test('Settings has a hidden Labs nav item and panel; renderLabsSettings hides it for non-hub-admins', async () => {
  expect(html).toMatch(/class="settings-nav-item hidden" data-tab="labs"/);
  expect(html).toMatch(/class="settings-panel" id="settings-tab-labs"/);

  const member = settingsDom();
  global.window = { terminalAPI: { isWeb: true, labsList: async () => LIST, membersMe: async () => ({ member: true, hubAdmin: false }) } };
  await labsUi.renderLabsSettings();
  expect(member.nav.classList.contains('hidden')).toBe(true);
  expect(member.panel.children).toHaveLength(0);

  const desktop = settingsDom();
  global.window = { terminalAPI: { isWeb: false } };
  await labsUi.renderLabsSettings();
  expect(desktop.nav.classList.contains('hidden')).toBe(true);

  const admin = settingsDom();
  global.window = { terminalAPI: { isWeb: true, labsList: async () => LIST, membersMe: async () => ({ member: true, hubAdmin: true }) } };
  await labsUi.renderLabsSettings();
  expect(admin.nav.classList.contains('hidden')).toBe(false);
  expect(admin.panel.children.length).toBeGreaterThan(0);

  // A lab switch (the hub may move this page off a lab whose key was just
  // rotated) keeps the panel and its key box; opening Settings draws it afresh.
  const drawn = admin.panel.children;
  await labsUi.renderLabsSettings({ keepKey: true });
  expect(admin.panel.children).toBe(drawn);
  await labsUi.renderLabsSettings();
  expect(admin.panel.children).not.toBe(drawn);
});

test('the install command comes with the shell-history hint (textContent)', async () => {
  const admin = settingsDom();
  global.window = { terminalAPI: { isWeb: true, labsList: async () => LIST, membersMe: async () => ({ member: true, hubAdmin: true }) } };
  await labsUi.renderLabsSettings();
  labsUi.showInstall('Bench', 'curl -fsSL https://labs.prateek.uk/install.sh | bash');
  const box = admin.panel.children[2];
  expect(box.classList.contains('hidden')).toBe(false);
  const texts = box.children.map((c) => c.textContent);
  expect(texts).toContain('Start the command with a space to keep the key out of your shell history.');
  const fn = ui.slice(ui.indexOf('function showInstall('), ui.indexOf('function rotateKey('));
  expect(fn).not.toMatch(/innerHTML/);
});

test('the exact confirm and warning texts', () => {
  expect(ui).toContain('This is the only time the key is shown. Copy it now.');
  expect(ui).toContain('`Rotate the key for ${name}? Its agent disconnects until you re-run the new install command.`');
  expect(ui).toContain('`Remove ${name}? Its members and open terminals are dropped. Nothing is deleted at the lab.`');
});

test('an offline lab says since when, in local time', () => {
  const fmt = (ms) => `T${ms}`;
  expect(labsUi.offlineNoticeView(LIST[2], fmt)).toBe(`Delhi Rack is offline since T${NOW - 2 * HOUR}.`);
  expect(labsUi.offlineNoticeView({ ...LIST[2], lastSeen: null }, fmt)).toBe('Delhi Rack is offline. It has not connected yet.');
  expect(labsUi.offlineNoticeView(LIST[1], fmt)).toBe(null);
  expect(labsUi.offlineNoticeView(undefined, fmt)).toBe(null);
  expect(html).toMatch(/id="lab-offline-notice" class="lab-offline-notice hidden"/);
});

test('new tabs carry the lab name only when you have more than one lab, and never twice', () => {
  const v = labsUi.labTabTitleView;
  expect(v('rpi-4', LIST, 'bbbbbbbb')).toBe("Bob's Bench · rpi-4");
  expect(v("Bob's Bench · rpi-4", LIST, 'bbbbbbbb')).toBe("Bob's Bench · rpi-4");   // a restored tab
  expect(v('Delhi Rack · rpi-4', LIST, 'bbbbbbbb')).toBe('Delhi Rack · rpi-4');
  expect(v('rpi-4', [LIST[0]], 'local')).toBe('rpi-4');
  expect(v('rpi-4', LIST, 'gone0000')).toBe('rpi-4');
  // The one place a new tab's title is made goes through it.
  const create = app.slice(app.indexOf('async function createTab('), app.indexOf('async function createTab(') + 1200);
  expect(create).toMatch(/typeof labTabTitle === 'function' \? labTabTitle\(/);
});

test('latestOnly: only the newest of overlapping requests counts', () => {
  const seq = labsUi.latestOnly();
  const a = seq.begin();
  const b = seq.begin();
  expect(seq.isCurrent(a)).toBe(false);
  expect(seq.isCurrent(b)).toBe(true);
});

test('a profile list that arrives after a lab switch is dropped, never rendered under the new lab', async () => {
  expect(app.slice(app.indexOf('async function loadProfiles('), app.indexOf('async function loadProfiles(') + 500))
    .toMatch(/typeof loadLabProfiles === 'function'/);
  const replies = [];
  global.window = { terminalAPI: { isWeb: true, loadProfiles: () => { const d = deferred(); replies.push(d); return d.promise; } } };
  const slowA = labsUi.loadLabProfiles();          // asked while lab A was selected
  const fastB = labsUi.loadLabProfiles();          // asked after switching to lab B
  replies[1].resolve([{ id: 'b1', name: 'B device' }]);
  replies[0].resolve([{ id: 'a1', name: 'A device' }]);
  expect(await fastB).toEqual([{ id: 'b1', name: 'B device' }]);
  expect(await slowA).toBe(null);
});

test('an offline selected lab loads as no profiles; any other failure still throws', async () => {
  const me = { member: true, anyLab: true, labId: 'dddddddd' };
  const notice = fakeEl('div');
  notice.classList.add('hidden');
  const title = fakeEl('span');
  title.removeAttribute = () => {};
  global.document = {
    getElementById: (id) => (id === 'lab-offline-notice' ? notice : null),
    querySelector: (sel) => (sel === '#hosts-sidebar .sidebar-title' ? title : null),
  };
  global.window = { terminalAPI: {
    isWeb: true, membersMe: async () => me, labsList: async () => LIST,
    loadProfiles: async () => { throw new Error('Lab Delhi Rack went offline.'); },
  } };
  expect(await labsUi.loadLabProfiles()).toEqual([]);
  expect(notice.classList.contains('hidden')).toBe(false);
  expect(notice.textContent).toMatch(/^Delhi Rack is offline since .+\.$/);
  expect(title.classList.contains('lab-switcher')).toBe(true);   // 4 labs: the title is a switcher
  me.labId = 'bbbbbbbb';                          // online: the error is real
  await expect(labsUi.loadLabProfiles()).rejects.toThrow('went offline');
  await flush();
});

test('a switch whose profile load fails still shows the lab the hub selected, with no devices from the old one', async () => {
  const title = fakeEl('span');
  title.removeAttribute = () => {};
  global.document = {
    getElementById: () => null,
    querySelector: (sel) => (sel === '#hosts-sidebar .sidebar-title' ? title : null),
    addEventListener() {},
  };
  const shown = [];
  let selected = 'local';
  global.window = { terminalAPI: {
    isWeb: true,
    labsList: async () => LIST,
    membersMe: async () => ({ member: true, anyLab: true, labId: selected }),
    labsSelect: async (id) => { selected = id; return { id, name: LIST.find((l) => l.id === id).name }; },
    getLab: async () => ({ name: LIST.find((l) => l.id === selected).name, admin: false }),
    onLabsChanged() {},
  } };
  const rendered = [];
  global.state = { profiles: [{ id: 'a1', name: 'lab A device' }] };
  global.renderSidebarHosts = () => rendered.push(global.state.profiles.length);
  global.loadProfiles = async () => { throw new Error('Lab "Bob\'s Bench" did not answer.'); };
  try {
    await labsUi.initLabsUI({ showLab: (i) => shown.push(i) });
    await expect(labsUi.switchLab('bbbbbbbb')).rejects.toThrow('did not answer');
    expect(shown).toEqual([{ name: "Bob's Bench", admin: false }]);   // the title follows the hub
    expect(global.state.profiles).toEqual([]);                        // lab A's devices are gone
    expect(rendered).toEqual([0]);
  } finally {
    delete global.state; delete global.renderSidebarHosts; delete global.loadProfiles;
  }
});

test('members:changed refreshes the switcher: someone just added to a second lab sees it without a reload', async () => {
  const title = fakeEl('span');
  title.removeAttribute = () => {};
  global.document = {
    getElementById: () => null,
    querySelector: (sel) => (sel === '#hosts-sidebar .sidebar-title' ? title : null),
    addEventListener() {},
  };
  let list = [LIST[0]];
  const onMembers = [];
  global.window = { terminalAPI: {
    isWeb: true,
    labsList: async () => list,
    membersMe: async () => ({ member: true, anyLab: true, labId: 'local' }),
    onLabsChanged() {},
    onMembersChanged: (cb) => onMembers.push(cb),
  } };
  await labsUi.initLabsUI({ showLab: () => {} });
  expect(title.classList.contains('lab-switcher')).toBe(false);   // one lab: no switcher yet
  expect(onMembers).toHaveLength(1);
  list = [LIST[0], LIST[1]];                                     // an admin of Bob's Bench added this person
  onMembers[0]();
  await flush(); await flush();
  expect(title.classList.contains('lab-switcher')).toBe(true);
});

test('no empty catches: failures are at least logged', () => {
  const members = fs.readFileSync(path.join(root, 'js/members-ui.js'), 'utf-8');
  expect(ui).not.toMatch(/\.catch\(\(\) => \{\}\)/);
  expect(members.slice(members.indexOf('let membersRefresh'))).not.toMatch(/\.catch\(\(\) => \{\}\)/);
  // A once-only key is never dropped: with no panel to show it in, it is alerted.
  const fn = ui.slice(ui.indexOf('function showInstall('), ui.indexOf('function rotateKey('));
  expect(fn).toMatch(/if \(!box\) \{ alert\(/);
  // The outside-click closer only closes the menu it was armed for.
  expect(ui).toMatch(/if \(switcherMenu === menu\) closeSwitcher\(\)/);
});
