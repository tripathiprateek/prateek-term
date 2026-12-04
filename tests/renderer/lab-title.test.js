'use strict';
/**
 * Web only: the sidebar title is the lab's name ("Prateek's Lab") instead of
 * "Hosts"; an admin double-clicks it to rename the lab for everyone.
 */
const fs = require('fs');
const path = require('path');

const src = fs.readFileSync(path.join(__dirname, '../../src/renderer/js/app.js'), 'utf-8');

function extractFn(name) {
  const start = src.indexOf(`async function ${name}(`);
  if (start === -1) throw new Error(`${name} not found in app.js`);
  let depth = 0; let i = start;
  for (; i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}' && --depth === 0) { i++; break; }
  }
  return src.slice(start, i);
}

/** A tiny element: text, title, classes, children and listeners. */
function fakeEl(tag = 'span') {
  const listeners = {};
  const el = {
    tagName: tag, title: '', value: '', children: [], classes: new Set(),
    _text: 'Hosts',
    get textContent() { return this._text; },
    set textContent(v) { this._text = String(v); this.children = []; },
    classList: { add: (c) => el.classes.add(c) },
    addEventListener: (ev, cb) => { listeners[ev] = cb; },
    fire: (ev, arg = {}) => listeners[ev] && listeners[ev]({ preventDefault() {}, ...arg }),
    replaceChildren: (child) => { el._text = ''; el.children = [child]; },
    focus() {}, select() {},
  };
  return el;
}

function setup(info, { isWeb = true, renameLab } = {}) {
  const title = fakeEl();
  const created = [];
  const document = {
    querySelector: (sel) => (sel === '#hosts-sidebar .sidebar-title' ? title : null),
    createElement: (t) => { const e = fakeEl(t); created.push(e); return e; },
  };
  const alerts = [];
  const changed = [];
  const api = {
    isWeb,
    getLab: async () => info,
    renameLab: renameLab || (async (n) => n),
    onLabChanged: (cb) => changed.push(cb),
  };
  // eslint-disable-next-line no-new-func
  const initLabTitle = new Function('window', 'document', 'alert',
    `${extractFn('initLabTitle')}\nreturn initLabTitle;`)({ terminalAPI: api }, document, (m) => alerts.push(m));
  return { initLabTitle, title, created, alerts, changed };
}

const flush = () => new Promise((r) => setImmediate(r));

test('the title shows the lab name, and follows renames made elsewhere', async () => {
  const t = setup({ name: "Prateek's Lab", admin: false });
  await t.initLabTitle();
  expect(t.title.textContent).toBe("Prateek's Lab");
  t.changed[0]({ name: 'Bench A' });
  expect(t.title.textContent).toBe('Bench A');
});

test('the desktop app keeps "Hosts"', async () => {
  const t = setup({ name: 'X', admin: true }, { isWeb: false });
  await t.initLabTitle();
  expect(t.title.textContent).toBe('Hosts');
});

test('a non-admin double-click does nothing', async () => {
  const t = setup({ name: "Prateek's Lab", admin: false });
  await t.initLabTitle();
  t.title.fire('dblclick');
  expect(t.created).toHaveLength(0);
});

test('an admin renames inline: Enter saves, Escape cancels', async () => {
  const saved = [];
  const t = setup({ name: "Prateek's Lab", admin: true }, { renameLab: async (n) => { saved.push(n); return n; } });
  await t.initLabTitle();
  t.title.fire('dblclick');
  const input = t.created[0];
  input.value = 'Bench A';
  input.fire('keydown', { key: 'Enter' });
  await flush();
  expect(saved).toEqual(['Bench A']);
  expect(t.title.textContent).toBe('Bench A');

  t.title.fire('dblclick');
  const again = t.created[1];
  again.value = 'Nope';
  again.fire('keydown', { key: 'Escape' });
  again.fire('blur');
  await flush();
  expect(saved).toEqual(['Bench A']);
  expect(t.title.textContent).toBe('Bench A');
});

test('a refused rename keeps the old name and says why', async () => {
  const t = setup({ name: "Prateek's Lab", admin: true }, { renameLab: async () => { throw new Error('Only an admin can rename the lab.'); } });
  await t.initLabTitle();
  t.title.fire('dblclick');
  t.created[0].value = 'Mine';
  t.created[0].fire('blur');
  await flush();
  expect(t.title.textContent).toBe("Prateek's Lab");
  expect(t.alerts).toEqual(['Only an admin can rename the lab.']);
});
