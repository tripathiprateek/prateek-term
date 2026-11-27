'use strict';
/**
 * Importing a JSON export updates profiles that already exist (same id) and adds
 * the rest. Re-importing an export is how a fixed profile (e.g. a key now carried
 * inline) reaches another machine or the web client, so skipping duplicates
 * silently kept the broken copy.
 */
const fs = require('fs');
const path = require('path');

const src = fs.readFileSync(path.join(__dirname, '../../src/renderer/js/app.js'), 'utf-8');
const start = src.indexOf('function mergeImportedProfiles(');
if (start === -1) throw new Error('mergeImportedProfiles not found in app.js');
let depth = 0; let i = start;
for (; i < src.length; i++) {
  if (src[i] === '{') depth++;
  else if (src[i] === '}' && --depth === 0) { i++; break; }
}
// eslint-disable-next-line no-new-func
const mergeImportedProfiles = new Function(`${src.slice(start, i)}\nreturn mergeImportedProfiles;`)();

test('same id replaces in place, new ids are appended, counts are reported', () => {
  const existing = [{ id: 'a', name: 'A', pemFile: '/Users/me/a.pem' }, { id: 'b', name: 'B' }];
  const imported = [{ id: 'a', name: 'A', pemFile: null, pemText: 'KEY' }, { id: 'c', name: 'C' }];
  const r = mergeImportedProfiles(existing, imported);
  expect(r.profiles.map((p) => p.id)).toEqual(['a', 'b', 'c']);
  expect(r.profiles[0]).toEqual(imported[0]);
  expect(r).toMatchObject({ added: 1, updated: 1 });
  expect(existing[0].pemFile).toBe('/Users/me/a.pem'); // input untouched
});

test('entries that are not profile objects are ignored', () => {
  const r = mergeImportedProfiles([], [null, 'x', { id: 'a' }]);
  expect(r.profiles).toEqual([{ id: 'a' }]);
  expect(r).toMatchObject({ added: 1, updated: 0 });
});

test('importJSON uses it and reports both counts', () => {
  expect(src).toMatch(/async function importJSON\(\)[\s\S]{0,600}mergeImportedProfiles\(state\.profiles, imported\)[\s\S]{0,400}added[\s\S]{0,80}updated/);
});
