'use strict';
/**
 * Lab members on the page (web only; the desktop preload has no membersMe, so
 * nothing here runs there). The server (src/web/members.js) enforces every
 * rule; this only shows them:
 *
 *  - checkLabAccess(): before the app loads, someone in no lab at all gets a
 *    "not in the lab yet" screen with Request access, and nothing else loads.
 *    A member of any lab passes (the hub selects one of theirs: labs-ui.js).
 *  - initMembersUI(): lab admins right-click the lab name for Members… (add,
 *    change role, remove, approve or decline requests); a badge counts requests.
 *    Anyone removed while the page is open is sent back to the no-access screen.
 *
 * Emails are only ever set with textContent.
 */

/** What the no-access screen says for this account. */
function noAccessView(me) {
  const lab = me.labName || 'this lab';
  return {
    title: `You're not in ${lab} yet`,
    body: `Signed in as ${me.email}. A lab admin needs to add you before you can use its devices.`,
    button: me.requested ? null : 'Request access',
    status: me.requested ? 'Your request is waiting for a lab admin. This page opens by itself once you are added.' : '',
  };
}

/** One row per member for the Members window. */
function memberRowsView(list, myEmail) {
  return (list.members || []).map((m) => ({
    email: m.email,
    role: m.role,
    you: m.email === myEmail,
    editable: !m.hubAdmin,
    note: m.hubAdmin
      ? 'hub admin (ADMIN_EMAILS on the server)'
      : (m.addedBy ? `added by ${m.addedBy}${m.addedAt ? ` on ${m.addedAt.slice(0, 10)}` : ''}` : ''),
  }));
}

function mkEl(tag, className, text) {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text != null) e.textContent = text;
  return e;
}

function mkButton(text, className, onClick) {
  const b = mkEl('button', className, text);
  b.type = 'button';
  b.addEventListener('click', onClick);
  return b;
}

/** Run a member change; on refusal say why. The server's members:changed redraws. */
async function memberAction(fn) {
  try { await fn(); } catch (err) { alert(err.message || String(err)); }
}

function renderNoAccess(me) {
  const api = window.terminalAPI;
  const v = noAccessView(me);
  let box = document.getElementById('lab-no-access');
  if (!box) {
    box = mkEl('div', 'lab-no-access');
    box.id = 'lab-no-access';
    document.body.appendChild(box);
  }
  const card = mkEl('div', 'lab-no-access-card');
  card.append(mkEl('h2', null, v.title), mkEl('p', null, v.body));
  if (v.button) {
    const b = mkButton(v.button, 'btn btn-primary', async () => {
      b.disabled = true;
      try {
        await api.requestAccess();
        renderNoAccess({ ...me, requested: true });
      } catch (err) {
        b.disabled = false;
        alert(err.message || String(err));
      }
    });
    card.append(b);
  }
  if (v.status) card.append(mkEl('p', 'lab-no-access-status', v.status));
  const out = mkEl('a', 'lab-no-access-signout', 'Signed in with the wrong account? Sign out');
  out.href = '/cdn-cgi/access/logout';
  card.append(out);
  box.replaceChildren(card);
}

/** A member of the selected lab, or (multi-lab hub) of any lab. */
const inSomeLab = (me) => !!(me && (me.member || me.anyLab));

/** Web: false (with the no-access screen shown) when this account is in no lab. */
// eslint-disable-next-line no-unused-vars -- called from app.js
async function checkLabAccess() {
  const api = window.terminalAPI;
  if (!api.isWeb || typeof api.membersMe !== 'function') return true;
  const me = await api.membersMe();
  if (!me || inSomeLab(me)) return true;   // null: a server without a member list
  renderNoAccess(me);
  api.onMembersChanged(async () => {
    const now = await api.membersMe();
    if (inSomeLab(now)) window.location.reload();
    else if (now) renderNoAccess(now);
  });
  return false;
}

// ----- Members window (lab admins) -----

let membersModal = null;
let membersRefresh = null;   // set by initMembersUI

/** Re-read who you are in the (newly) selected lab: badge, Members… and its window. */
// eslint-disable-next-line no-unused-vars -- called from labs-ui.js after a lab switch
function refreshMembersUI() {
  if (membersRefresh) membersRefresh().catch((err) => console.warn('[members] refresh after a lab switch:', err));
}

function closeMembersWindow() {
  if (membersModal) membersModal.remove();
  membersModal = null;
}

function roleSelect(value, onChange) {
  const s = mkEl('select', 'members-role');
  for (const r of ['member', 'admin']) {
    const o = mkEl('option', null, r);
    o.value = r;
    s.append(o);
  }
  s.value = value;
  if (onChange) s.addEventListener('change', () => onChange(s.value));
  return s;
}

function requestsSection(list) {
  const api = window.terminalAPI;
  if (!list.requests.length) return null;
  const sec = mkEl('section', 'members-section');
  sec.append(mkEl('h3', null, `Asking to join (${list.requests.length})`));
  for (const r of list.requests) {
    const row = mkEl('div', 'members-row');
    row.append(
      mkEl('span', 'members-email', r.email),
      mkEl('span', 'members-note', `asked on ${String(r.at).slice(0, 10)}`),
      mkButton('Approve', 'btn btn-primary', () => memberAction(() => api.addMember(r.email, 'member'))),
      mkButton('Decline', 'btn btn-secondary', () => memberAction(() => api.declineMember(r.email))),
    );
    sec.append(row);
  }
  return sec;
}

function peopleSection(list, me) {
  const api = window.terminalAPI;
  const rows = memberRowsView(list, me.email);
  const sec = mkEl('section', 'members-section');
  sec.append(mkEl('h3', null, `Members (${rows.length})`));
  for (const m of rows) {
    const row = mkEl('div', 'members-row');
    row.append(mkEl('span', 'members-email', m.you ? `${m.email} (you)` : m.email));
    if (m.editable) {
      row.append(
        roleSelect(m.role, (role) => memberAction(() => api.setMemberRole(m.email, role))),
        mkEl('span', 'members-note', m.note),
        mkButton('Remove', 'btn btn-secondary', () => {
          if (!confirm(`Remove ${m.email} from the lab? Their open terminals close and their reservations are released.`)) return;
          memberAction(() => api.removeMember(m.email));
        }),
      );
    } else {
      row.append(mkEl('span', 'members-role-fixed', m.role), mkEl('span', 'members-note', m.note));
    }
    sec.append(row);
  }
  return sec;
}

function addSection() {
  const api = window.terminalAPI;
  const form = mkEl('form', 'members-add');
  const email = mkEl('input');
  email.type = 'email';
  email.placeholder = 'name@company.com';
  email.required = true;
  email.setAttribute('aria-label', 'Email to add');
  const role = roleSelect('member');
  form.append(email, role, mkButton('Add', 'btn btn-primary', () => form.requestSubmit()));
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    memberAction(async () => { await api.addMember(email.value.trim(), role.value); email.value = ''; });
  });
  return form;
}

function renderMembersWindow(list, me, labName) {
  if (!membersModal) return;
  const body = membersModal.querySelector('.members-body');
  body.replaceChildren(...[requestsSection(list), peopleSection(list, me), addSection()].filter(Boolean));
  membersModal.querySelector('h2').textContent = `Members of ${labName || 'the lab'}`;
}

async function openMembersWindow() {
  const api = window.terminalAPI;
  if (!membersModal) {
    membersModal = mkEl('div', 'modal members-modal');
    const backdrop = mkEl('div', 'modal-backdrop');
    backdrop.addEventListener('click', closeMembersWindow);
    const content = mkEl('div', 'modal-content members-content');
    const header = mkEl('div', 'modal-header');
    header.append(mkEl('h2', null, 'Members'), mkButton('×', 'modal-close', closeMembersWindow));
    content.append(header, mkEl('div', 'members-body'));
    membersModal.append(backdrop, content);
    membersModal.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeMembersWindow(); });
    document.body.appendChild(membersModal);
  }
  const me = await api.membersMe();
  await memberAction(async () => renderMembersWindow(await api.listMembers(), me, me.labName));
}

// ----- Settings → Lab (web) -----

function settingsSection(title, desc) {
  const sec = mkEl('section', 'settings-section');
  sec.append(mkEl('h3', 'settings-section-title', title));
  if (desc) sec.append(mkEl('p', 'settings-section-desc', desc));
  return sec;
}

function labNameSection(me) {
  const api = window.terminalAPI;
  const sec = settingsSection('Lab name', me.admin
    ? 'Shown at the top of the sidebar for everyone in the lab, and to AI agents.'
    : 'Only a lab admin can rename the lab.');
  const form = mkEl('form', 'members-add');
  const input = mkEl('input');
  input.value = me.labName || '';
  input.maxLength = 60;
  input.disabled = !me.admin;
  input.setAttribute('aria-label', 'Lab name');
  form.append(input);
  if (me.admin) form.append(mkButton('Save', 'btn btn-primary', () => form.requestSubmit()));
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    memberAction(() => api.renameLab(input.value.trim()));
  });
  sec.append(form);
  return sec;
}

/**
 * Settings opened (app.js), or the page switched labs (labs-ui.js, keepLabsKey):
 * Settings → Lab, and Settings → Labs. Opening Settings draws Labs afresh,
 * which clears an install command shown there; a switch keeps it, as the hub
 * moves pages off a lab whose key was just rotated before the reply arrives.
 */
// eslint-disable-next-line no-unused-vars -- called from app.js (openSettings) and labs-ui.js
async function renderLabSettings({ keepLabsKey = false } = {}) {
  if (typeof renderLabsSettings === 'function') {
    renderLabsSettings({ keepKey: keepLabsKey }).catch((err) => console.warn('[labs] Settings → Labs:', err));
  }
  return drawLabTab();
}

/** Settings → Lab: the lab name, and (for admins) the same member controls as Members…. */
async function drawLabTab() {
  const api = window.terminalAPI;
  const nav = document.querySelector('.settings-nav-item[data-tab="lab"]');
  const panel = document.getElementById('settings-tab-lab');
  if (!nav || !panel) return;
  if (!api.isWeb || typeof api.membersMe !== 'function') { nav.classList.add('hidden'); return; }
  const me = await api.membersMe();
  if (!me || !me.member) { nav.classList.add('hidden'); return; }
  nav.classList.remove('hidden');
  const parts = [labNameSection(me)];
  if (me.admin) {
    const list = await api.listMembers();
    const people = settingsSection('Members', 'Add people by the email they sign in with. Removing someone closes their open terminals and releases their reservations. Hub admins (ADMIN_EMAILS) are set on the server.');
    people.append(...[requestsSection(list), peopleSection(list, me), addSection()].filter(Boolean));
    parts.push(people);
  } else {
    parts.push(settingsSection('Your access', `You are a member of ${me.labName || 'this lab'}, signed in as ${me.email}. A lab admin manages who belongs here.`));
  }
  panel.replaceChildren(...parts);
}

/** Web: lab admins get Members… on the lab name, and a badge for pending requests. */
// eslint-disable-next-line no-unused-vars -- called from app.js
async function initMembersUI() {
  const api = window.terminalAPI;
  if (!api.isWeb || typeof api.membersMe !== 'function') return;
  const title = document.querySelector('#hosts-sidebar .sidebar-title');
  let me = await api.membersMe();
  if (!me || !title) return;
  const badge = mkButton('', 'lab-requests-badge hidden', openMembersWindow);
  title.after(badge);

  const refresh = async () => {
    me = await api.membersMe();
    if (!me) return;
    if (!inSomeLab(me)) { window.location.reload(); return; }   // removed: back to the no-access screen
    if (!me.admin) { badge.classList.add('hidden'); closeMembersWindow(); return; }
    const list = await api.listMembers();
    const n = list.requests.length;
    badge.textContent = String(n);
    badge.title = `${n} ${n === 1 ? 'person is' : 'people are'} asking to join. Click to review.`;
    badge.classList.toggle('hidden', !n);
    renderMembersWindow(list, me, me.labName);
  };
  membersRefresh = refresh;
  // Member news redraws Settings → Lab only: a key shown in Settings → Labs stays.
  const refreshSettings = () => drawLabTab().catch((err) => console.warn('[members] Settings → Lab:', err));

  title.addEventListener('contextmenu', (e) => {
    if (!me.admin) return;
    e.preventDefault();
    e.stopPropagation();
    if (typeof dismissContextMenu === 'function') dismissContextMenu();   // app.js
    const menu = mkEl('div', 'context-menu');
    menu.style.left = `${e.clientX}px`;
    menu.style.top = `${e.clientY}px`;
    const item = (text, fn) => {
      const i = mkEl('div', 'context-menu-item', text);
      i.addEventListener('click', () => { menu.remove(); fn(); });
      return i;
    };
    menu.append(
      item('Members…', openMembersWindow),
      item('Rename lab…', () => title.dispatchEvent(new MouseEvent('dblclick'))),
    );
    document.body.appendChild(menu);
    setTimeout(() => document.addEventListener('click', () => menu.remove(), { once: true }), 0);
  });
  api.onMembersChanged(() => { refresh().catch((err) => console.warn('[members] refresh:', err)); refreshSettings(); });
  if (typeof api.onLabChanged === 'function') api.onLabChanged(refreshSettings);
  await refresh();
}

if (typeof module !== 'undefined') module.exports = { noAccessView, memberRowsView, checkLabAccess };
