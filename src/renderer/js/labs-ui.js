'use strict';
/**
 * Labs on the page (web, multi-lab hub). The desktop preload has no labsList,
 * so here nothing runs there beyond pass-throughs. The hub (src/web/hub-rpc.js)
 * enforces every rule; this only shows them:
 *
 *  - The lab title is a switcher when you belong to more than one lab: a click
 *    lists your labs, each with an online dot. Picking one selects it on the
 *    hub, then reloads the profiles, Settings → Lab, and the title. With one
 *    lab it looks as before: no arrow, no menu.
 *  - loadLabProfiles(): app.js's loadProfiles goes through it. A reply that a
 *    newer load (or a switch) overtook is dropped, so one lab's devices never
 *    render under another. An offline selected lab loads as no devices, with
 *    "<name> is offline since <time>." above the list.
 *  - labTabTitle(): with more than one lab, a new tab is "<lab> · <name>".
 *  - Settings → Labs (hub admins): every lab, Add lab, Rotate key, Remove. A
 *    lab key is shown once, only in that panel's read-only install-command
 *    field, and is gone when the panel is drawn again.
 *
 * Text is only ever set with textContent.
 */

const LAB_SEP = ' · ';

const labsState = { list: [], selectedId: null, showLab: null };

// ----- pure views (exported for tests) -----

const localTime = (ms) => new Date(ms).toLocaleString();

/** Why a lab is not online, for its switcher row: '' when it is. */
function switcherNote(lab, fmt) {
  if (lab.online) return '';
  if (lab.refused) return 'agent too old/new';
  const t = Date.parse(lab.lastSeen || '');
  return Number.isFinite(t) ? `offline since ${fmt(t)}` : 'not connected yet';
}

/** The switcher's rows. */
function labSwitcherView(list, selectedId, fmt = localTime) {
  return (list || []).map((l) => ({
    id: l.id, name: l.name, online: !!l.online, selected: l.id === selectedId, note: switcherNote(l, fmt),
  }));
}

/** Log a failure nobody is waiting on (the page carries on). */
const warn = (what) => (err) => console.warn(`[labs] ${what}:`, err);

/** "offline 5m" / "offline 2h" / "offline 3d" since lastSeen; "offline" if never seen. */
function offlineFor(lastSeen, nowMs) {
  const t = Date.parse(lastSeen || '');
  if (!Number.isFinite(t)) return 'offline';
  const mins = Math.max(1, Math.floor((nowMs - t) / 60000));
  if (mins < 60) return `offline ${mins}m`;
  const hours = Math.floor(mins / 60);
  return hours < 24 ? `offline ${hours}h` : `offline ${Math.floor(hours / 24)}d`;
}

/** Settings → Labs table rows. */
function labsTableView(list, nowMs) {
  return (list || []).map((l) => ({
    id: l.id,
    name: l.name,
    owner: l.id === 'local' ? '(this hub)' : (l.owner || '—'),
    status: l.refused ? 'agent too old/new' : (l.online ? 'online' : offlineFor(l.lastSeen, nowMs)),
    agent: l.agentVersion || '—',
  }));
}

/** What the profile area says for the selected lab, or null when it is online. */
function offlineNoticeView(lab, fmt = localTime) {
  if (!lab || lab.online) return null;
  const t = Date.parse(lab.lastSeen || '');
  return Number.isFinite(t) ? `${lab.name} is offline since ${fmt(t)}.` : `${lab.name} is offline. It has not connected yet.`;
}

/** A new tab's title: prefixed with the lab when you have more than one, never twice. */
function labTabTitleView(name, list, selectedId) {
  const labs = list || [];
  const lab = labs.find((l) => l.id === selectedId);
  if (labs.length < 2 || !lab) return name;
  if (labs.some((l) => String(name).startsWith(`${l.name}${LAB_SEP}`))) return name;   // a restored tab
  return `${lab.name}${LAB_SEP}${name}`;
}

/** Overlapping requests: only the newest one's answer counts. */
function latestOnly() {
  let n = 0;
  return { begin: () => ++n, isCurrent: (t) => t === n };
}

const profileLoads = latestOnly();
const labSwitches = latestOnly();

// ----- state -----

const selectedLab = () => labsState.list.find((l) => l.id === labsState.selectedId);

/** Your labs and which one this page works on (members:me's labId). */
async function refreshLabsState() {
  const api = window.terminalAPI;
  const [list, me] = await Promise.all([api.labsList(), api.membersMe()]);
  labsState.list = Array.isArray(list) ? list : [];
  if (me && me.labId) labsState.selectedId = me.labId;
}

/**
 * The profiles for app.js's loadProfiles: null when a newer load (or a lab
 * switch) overtook this one, [] when the selected lab is offline.
 */
// eslint-disable-next-line no-unused-vars -- called from app.js (loadProfiles)
async function loadLabProfiles() {
  const api = window.terminalAPI;
  const turn = profileLoads.begin();
  try {
    const profiles = await api.loadProfiles();
    return profileLoads.isCurrent(turn) ? profiles : null;
  } catch (err) {
    if (!profileLoads.isCurrent(turn)) return null;
    if (!api.isWeb || typeof api.labsList !== 'function') throw err;
    await refreshLabsState();
    if (!profileLoads.isCurrent(turn)) return null;
    const lab = selectedLab();
    if (lab && !lab.online) {
      console.warn(`[labs] ${lab.name} is offline; showing no devices:`, err);
      drawLabState();
      return [];
    }
    throw err;
  }
}

/** app.js (createTab): the title for a new tab. */
// eslint-disable-next-line no-unused-vars -- called from app.js
function labTabTitle(name) {
  return labTabTitleView(name, labsState.list, labsState.selectedId);
}

// ----- DOM helpers (own names: members-ui.js has mkEl / mkButton) -----

function labsEl(tag, className, text) {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text != null) e.textContent = text;
  return e;
}

function labsButton(text, className, onClick) {
  const b = labsEl('button', className, text);
  b.type = 'button';
  b.addEventListener('click', onClick);
  return b;
}

async function labsAction(fn) {
  try { await fn(); } catch (err) { alert(err.message || String(err)); }
}

// ----- the switcher -----

let switcherMenu = null;

function closeSwitcher() {
  if (switcherMenu) switcherMenu.remove();
  switcherMenu = null;
}

const sidebarTitle = () => document.querySelector('#hosts-sidebar .sidebar-title');

/** The title's arrow (more than one lab) and the offline notice above the device list. */
function drawLabState() {
  const title = sidebarTitle();
  const many = labsState.list.length > 1;
  if (title) {
    title.classList.toggle('lab-switcher', many);
    if (many) {
      title.tabIndex = 0;
      title.setAttribute('role', 'button');
      title.setAttribute('aria-haspopup', 'menu');
    } else {
      title.removeAttribute('tabindex');
      title.removeAttribute('role');
      title.removeAttribute('aria-haspopup');
    }
  }
  const notice = document.getElementById('lab-offline-notice');
  if (notice) {
    const text = offlineNoticeView(selectedLab());
    notice.textContent = text || '';
    notice.classList.toggle('hidden', !text);
  }
}

function switcherItem(row) {
  const item = labsEl('div', `context-menu-item lab-switcher-item${row.selected ? ' selected' : ''}`);
  item.setAttribute('role', 'menuitemradio');
  item.setAttribute('aria-checked', String(row.selected));
  item.title = `${row.name} (${row.online ? 'online' : 'offline'})`;
  item.append(labsEl('span', `lab-dot${row.online ? ' online' : ''}`), labsEl('span', 'lab-switcher-name', row.name));
  if (row.note) item.append(labsEl('span', 'lab-switcher-note', row.note));
  item.addEventListener('click', () => {
    closeSwitcher();
    if (!row.selected) labsAction(() => switchLab(row.id));
  });
  return item;
}

function openSwitcher(title) {
  closeSwitcher();
  const rows = labSwitcherView(labsState.list, labsState.selectedId);
  if (rows.length < 2) return;
  if (typeof dismissContextMenu === 'function') dismissContextMenu();   // app.js
  const menu = labsEl('div', 'context-menu lab-switcher-menu');
  menu.setAttribute('role', 'menu');
  const r = title.getBoundingClientRect();
  menu.style.left = `${Math.round(r.left)}px`;
  menu.style.top = `${Math.round(r.bottom + 4)}px`;
  menu.append(...rows.map(switcherItem));
  document.body.appendChild(menu);
  switcherMenu = menu;
  // Armed for this menu only: one left over from a menu closed by Escape or a
  // pick must not close the next one.
  setTimeout(() => document.addEventListener('click', () => { if (switcherMenu === menu) closeSwitcher(); }, { once: true }), 0);
}

/** The lab left behind shows no devices while the new lab's load is on its way (or fails). */
function clearProfiles() {
  if (typeof state === 'undefined' || !state) return;   // app.js
  state.profiles = [];
  for (const fn of ['renderProfilesList', 'renderSidebarTagFilters', 'renderSidebarHosts']) {
    if (typeof globalThis[fn] === 'function') globalThis[fn]();
  }
}

/** The title (name and rename rights) of the lab the hub has selected for this page. */
async function showSelectedLab() {
  if (!labsState.showLab) return;
  try {
    labsState.showLab(await window.terminalAPI.getLab());
  } catch (err) {
    warn('reading the selected lab')(err);
    const lab = selectedLab();
    if (lab) labsState.showLab({ name: lab.name, admin: !!lab.admin });
  }
}

/**
 * After the hub's selected lab changed: devices, Settings → Lab, members, then
 * the title. The title and settings follow the hub's selection even when the
 * profile load fails, so the page is never half-switched.
 */
async function afterSwitch() {
  clearProfiles();
  drawLabState();
  try {
    if (typeof loadProfiles === 'function') await loadProfiles();   // app.js
  } finally {
    if (typeof renderLabSettings === 'function') renderLabSettings({ keepLabsKey: true }).catch(warn('Settings → Lab'));   // members-ui.js
    if (typeof refreshMembersUI === 'function') refreshMembersUI();   // members-ui.js
    await showSelectedLab();
  }
}

async function switchLab(id) {
  const api = window.terminalAPI;
  const turn = labSwitches.begin();
  profileLoads.begin();   // a load still in flight is for the lab being left
  const res = await api.labsSelect(id);
  if (!labSwitches.isCurrent(turn)) return;
  labsState.selectedId = res.id;
  await afterSwitch();
}

/** labs:changed: a lab came, went, was renamed or went on/offline; maybe you were moved off one. */
async function onLabsChanged() {
  const beforeId = labsState.selectedId;
  const before = selectedLab();
  await refreshLabsState();
  closeSwitcher();
  drawLabState();
  drawLabsTable().catch(warn('the labs table'));
  if (labsState.selectedId !== beforeId) { await afterSwitch(); return; }
  const now = selectedLab();
  if (before && now && before.online !== now.online && typeof loadProfiles === 'function') await loadProfiles();
}

/**
 * Web: the lab title becomes a switcher (more than one lab). Called from
 * app.js's initLabTitle, which hands over its show() so a switch updates the
 * name and the rename rights together.
 */
// eslint-disable-next-line no-unused-vars -- called from app.js (initLabTitle)
async function initLabsUI({ showLab } = {}) {
  const api = window.terminalAPI;
  if (!api.isWeb || typeof api.labsList !== 'function') return;
  const title = sidebarTitle();
  if (!title) return;
  labsState.showLab = typeof showLab === 'function' ? showLab : null;
  title.addEventListener('click', (e) => {
    if (e.target !== title) return;   // a click in the rename box
    if (switcherMenu) closeSwitcher(); else openSwitcher(title);
  });
  title.addEventListener('keydown', (e) => {
    if (e.target !== title || (e.key !== 'Enter' && e.key !== ' ')) return;
    e.preventDefault();
    openSwitcher(title);
  });
  title.addEventListener('dblclick', closeSwitcher);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeSwitcher(); });
  api.onLabsChanged(() => { onLabsChanged().catch(warn('labs:changed')); });
  // Being added to (or removed from) another lab is a members:changed, not a labs:changed.
  if (typeof api.onMembersChanged === 'function') {
    api.onMembersChanged(() => { onLabsChanged().catch(warn('members:changed')); });
  }
  await refreshLabsState();
  drawLabState();
}

// ----- Settings → Labs (hub admins) -----

let labsTableHolder = null;
let labsKeyBox = null;   // the one place a lab key is ever shown

function labsSection(title, desc) {
  const sec = labsEl('section', 'settings-section');
  sec.append(labsEl('h3', 'settings-section-title', title));
  if (desc) sec.append(labsEl('p', 'settings-section-desc', desc));
  return sec;
}

/** The install command, once, in a read-only field with Copy. */
function showInstall(labName, command) {
  const box = labsKeyBox;
  // The panel went away meanwhile: a key shown once must not be lost.
  if (!box) { alert(`Install command for ${labName} (the only time the key is shown):\n\n${command}`); return; }
  const field = labsEl('input', 'labs-key-field');
  field.type = 'text';
  field.readOnly = true;
  field.value = command;
  field.setAttribute('aria-label', `Install command for ${labName}`);
  field.addEventListener('focus', () => field.select());
  const copy = labsButton('Copy', 'btn btn-primary btn-sm', async () => {
    try { await navigator.clipboard.writeText(field.value); copy.textContent = 'Copied'; } catch { field.focus(); copy.textContent = 'Press ⌘C / Ctrl+C'; }
  });
  const row = labsEl('div', 'labs-key-row');
  row.append(field, copy);
  box.replaceChildren(
    labsEl('h3', 'settings-section-title', `Install command for ${labName}`),
    labsEl('p', 'labs-key-warning', 'This is the only time the key is shown. Copy it now.'),
    row,
    labsEl('p', 'settings-section-desc', 'Start the command with a space to keep the key out of your shell history.'),
    labsEl('p', 'settings-section-desc', "Run it on the lab's Linux machine. The agent dials out to this hub, so the lab needs no open port."),
  );
  box.classList.remove('hidden');
}

function rotateKey({ id, name }) {
  if (!confirm(`Rotate the key for ${name}? Its agent disconnects until you re-run the new install command.`)) return;
  labsAction(async () => showInstall(name, (await window.terminalAPI.labsRotateKey(id)).installCommand));
}

function removeLab({ id, name }) {
  if (!confirm(`Remove ${name}? Its members and open terminals are dropped. Nothing is deleted at the lab.`)) return;
  labsAction(() => window.terminalAPI.labsRemove(id));
}

function labRow(row) {
  const tr = labsEl('tr');
  tr.append(
    labsEl('td', 'labs-name', row.name),
    labsEl('td', 'labs-owner', row.owner),
    labsEl('td', `labs-status${row.status === 'online' ? ' online' : ''}`, row.status),
    labsEl('td', 'labs-agent', row.agent),
  );
  const actions = labsEl('td', 'labs-actions');
  if (row.id !== 'local') {   // the hub's own lab has no agent and no key
    actions.append(
      labsButton('Rotate key', 'btn btn-secondary btn-sm', () => rotateKey(row)),
      labsButton('Remove', 'btn btn-secondary btn-sm', () => removeLab(row)),
    );
  }
  tr.append(actions);
  return tr;
}

async function drawLabsTable() {
  const holder = labsTableHolder;
  if (!holder) return;
  let list;
  try { list = await window.terminalAPI.labsList(); } catch (err) {
    holder.replaceChildren(labsEl('p', 'settings-section-desc', err.message || String(err)));
    return;
  }
  if (holder !== labsTableHolder) return;   // the panel was drawn again meanwhile
  const table = labsEl('table', 'labs-table');
  const head = labsEl('tr');
  for (const h of ['Name', 'Owner', 'Status', 'Agent', '']) head.append(labsEl('th', null, h));
  table.append(head, ...labsTableView(list, Date.now()).map(labRow));
  holder.replaceChildren(table);
}

function labsInput(type, label, placeholder) {
  const i = labsEl('input');
  i.type = type;
  i.required = true;
  i.placeholder = placeholder;
  i.setAttribute('aria-label', label);
  return i;
}

function addLabSection() {
  const sec = labsSection('Add lab', "The owner becomes the lab's first admin. You get the install command to run at the lab.");
  const form = labsEl('form', 'members-add');
  const name = labsInput('text', 'Lab name', 'Lab name');
  name.maxLength = 60;
  const owner = labsInput('email', 'Owner email', 'owner@company.com');
  const add = labsEl('button', 'btn btn-primary', 'Add lab');
  add.type = 'submit';   // Enter in either field adds too
  form.append(name, owner, add);
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    labsAction(async () => {
      const labName = name.value.trim();
      const res = await window.terminalAPI.labsCreate(labName, owner.value.trim());
      name.value = '';
      owner.value = '';
      showInstall(labName, res.installCommand);
    });
  });
  sec.append(form);
  return sec;
}

/**
 * Settings → Labs: shown to hub admins only. Drawing it again clears any shown
 * key; keepKey (after a lab switch) only refreshes the table of a drawn panel.
 */
async function renderLabsSettings({ keepKey = false } = {}) {
  const api = window.terminalAPI;
  if (keepKey && labsTableHolder) { await drawLabsTable(); return; }
  const nav = document.querySelector('.settings-nav-item[data-tab="labs"]');
  const panel = document.getElementById('settings-tab-labs');
  if (!nav || !panel) return;
  const hide = () => {
    nav.classList.add('hidden');
    panel.replaceChildren();
    labsTableHolder = null;
    labsKeyBox = null;
  };
  if (!api.isWeb || typeof api.labsList !== 'function') { hide(); return; }
  const me = await api.membersMe();
  if (!me || !me.hubAdmin) { hide(); return; }
  nav.classList.remove('hidden');
  const table = labsSection('Labs', 'Every lab on this hub. A lab is online while its agent is connected.');
  labsTableHolder = labsEl('div', 'labs-table-wrap');
  table.append(labsTableHolder);
  labsKeyBox = labsEl('section', 'settings-section labs-key hidden');
  panel.replaceChildren(table, addLabSection(), labsKeyBox);
  await drawLabsTable();
}

if (typeof module !== 'undefined') {
  module.exports = {
    labSwitcherView, labsTableView, offlineNoticeView, labTabTitleView, latestOnly, loadLabProfiles, renderLabsSettings,
    initLabsUI, switchLab, showInstall,
  };
}
