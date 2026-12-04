'use strict';
/**
 * Export (JSON and SSH config, desktop and web) first asks which profiles to
 * export: a checklist, all ticked, with select all/none. Cancel exports nothing.
 */
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '../../src/renderer');
const src = fs.readFileSync(path.join(root, 'js/app.js'), 'utf-8');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf-8');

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
const selectProfiles = new Function(`${extractFn('selectProfiles')}\nreturn selectProfiles;`)();
// eslint-disable-next-line no-new-func
const { exportTagOptions, idsForTags } = new Function(
  `${extractFn('exportTagOptions')}\n${extractFn('idsForTags')}\nreturn { exportTagOptions, idsForTags };`)();

const TAGGED = [
  { id: 'a', tags: [{ name: 'AWS', color: '#f00' }] },
  { id: 'b', tags: [{ name: 'HOME', color: '#0f0' }, { name: 'AWS', color: '#f00' }] },
  { id: 'c', tags: [{ name: 'HOME', color: '#0f0' }] },
  { id: 'd' },
];

test('tag suggestions: every tag once, with its colour and how many profiles carry it, most used first', () => {
  expect(exportTagOptions(TAGGED)).toEqual([
    { name: 'AWS', color: '#f00', count: 2 },
    { name: 'HOME', color: '#0f0', count: 2 },
  ]);
  expect(exportTagOptions([{ id: 'x' }])).toEqual([]);
});

test('active tags tick the profiles carrying ANY of them; no active tag ticks everything', () => {
  expect([...idsForTags(TAGGED, new Set(['AWS']))]).toEqual(['a', 'b']);
  expect([...idsForTags(TAGGED, new Set(['AWS', 'HOME']))]).toEqual(['a', 'b', 'c']);
  expect([...idsForTags(TAGGED, new Set())]).toEqual(['a', 'b', 'c', 'd']);
});

test('the picker has a tag row', () => {
  expect(html).toContain('id="export-picker-tags"');
});

test('selectProfiles keeps the ticked ids, in the original order', () => {
  const list = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
  expect(selectProfiles(list, new Set(['c', 'a']))).toEqual([{ id: 'a' }, { id: 'c' }]);
  expect(selectProfiles(list, new Set())).toEqual([]);
});

test('the picker dialog exists, after the settings dialog so it stacks on top', () => {
  const picker = html.indexOf('id="export-picker-modal"');
  expect(picker).toBeGreaterThan(html.indexOf('id="settings-modal"'));
  for (const id of ['export-picker-list', 'export-picker-all', 'export-picker-none', 'export-picker-ok', 'export-picker-cancel']) {
    expect(html).toContain(`id="${id}"`);
  }
});

test('both exports ask first and stop on cancel', () => {
  for (const fn of ['exportJSON', 'exportSSHConfig']) {
    const body = extractFn(fn);
    expect(body).toMatch(/const chosen = await pickProfilesToExport\(/);
    expect(body).toMatch(/if \(!chosen\)/);
    expect(body).toMatch(new RegExp(`window\\.terminalAPI\\.${fn}\\(chosen\\)`));
  }
});

test('profile names reach the list as text, never as HTML', () => {
  const body = extractFn('pickProfilesToExport');
  expect(body).not.toMatch(/innerHTML\s*=\s*[^'"`]/);
  expect(body).toMatch(/textContent/);
});
