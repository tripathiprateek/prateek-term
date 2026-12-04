'use strict';
/**
 * Deleting several profiles at once: select hosts in the sidebar the usual way
 * (click, ⌘/Ctrl-click to add or remove, Shift-click for a range), then delete
 * them together from the right-click menu or the Delete key, after one
 * confirmation that names them. The built-in local terminal is never selectable.
 */
const fs = require('fs');
const path = require('path');

const app = fs.readFileSync(path.join(__dirname, '../../src/renderer/js/app.js'), 'utf-8');

function extractFn(name) {
  const start = app.indexOf(`function ${name}(`);
  if (start === -1) throw new Error(`${name} not found in app.js`);
  let depth = 0; let i = start;
  for (; i < app.length; i++) {
    if (app[i] === '{') depth++;
    else if (app[i] === '}' && --depth === 0) { i++; break; }
  }
  return app.slice(start, i);
}
// eslint-disable-next-line no-new-func
const { nextSelection, deleteConfirmText } = new Function(
  `${extractFn('nextSelection')}\n${extractFn('deleteConfirmText')}\nreturn { nextSelection, deleteConfirmText };`)();

const ORDER = ['a', 'b', 'c', 'd', 'e'];
const ids = (r) => [...r.selected].sort();

describe('nextSelection', () => {
  test('a plain click selects just that host and makes it the anchor', () => {
    const r = nextSelection(new Set(['a', 'c']), ORDER, 'a', 'd', {});
    expect(ids(r)).toEqual(['d']);
    expect(r.anchor).toBe('d');
  });

  test('⌘/Ctrl-click adds or removes one host, leaving the rest', () => {
    let r = nextSelection(new Set(['a']), ORDER, 'a', 'c', { toggle: true });
    expect(ids(r)).toEqual(['a', 'c']);
    r = nextSelection(r.selected, ORDER, r.anchor, 'a', { toggle: true });
    expect(ids(r)).toEqual(['c']);
  });

  test('Shift-click selects from the anchor to the clicked host, either direction', () => {
    expect(ids(nextSelection(new Set(['b']), ORDER, 'b', 'd', { range: true }))).toEqual(['b', 'c', 'd']);
    expect(ids(nextSelection(new Set(['d']), ORDER, 'd', 'a', { range: true }))).toEqual(['a', 'b', 'c', 'd']);
    // The anchor stays put, so a second Shift-click re-draws the range from it.
    expect(nextSelection(new Set(['b']), ORDER, 'b', 'd', { range: true }).anchor).toBe('b');
  });

  test('Shift-click with no usable anchor acts like a plain click', () => {
    expect(ids(nextSelection(new Set(), ORDER, null, 'c', { range: true }))).toEqual(['c']);
    expect(ids(nextSelection(new Set(), ORDER, 'gone', 'c', { range: true }))).toEqual(['c']);
  });

  test('the old selection is never changed in place', () => {
    const before = new Set(['a']);
    nextSelection(before, ORDER, 'a', 'b', { toggle: true });
    expect([...before]).toEqual(['a']);
  });
});

describe('deleteConfirmText', () => {
  test('names the profiles, and shortens a long list', () => {
    expect(deleteConfirmText(['r1', 'r2'], false)).toBe('Delete 2 profiles?\n\n• r1\n• r2');
    const many = deleteConfirmText(Array.from({ length: 13 }, (_, i) => `h${i}`), false);
    expect(many).toMatch(/• h9\n…and 3 more$/);
    expect(many).not.toMatch(/h10/);
  });

  test('on the web it warns that the shared list changes for everyone', () => {
    expect(deleteConfirmText(['r1'], true)).toMatch(/^Delete 1 profile\?[\s\S]*for everyone/);
  });
});

test('wired in: modifier clicks on hosts, a multi-delete menu, the Delete key, and the local terminal kept out', () => {
  expect(app).toMatch(/host\.addEventListener\('click'[\s\S]{0,400}nextSelection\(/);
  expect(app).toMatch(/function showMultiSelectMenu\(/);
  expect(extractFn('deleteSelectedProfiles')).toContain('LOCAL_PROFILE_ID');
  expect(app).toMatch(/e\.key === 'Delete'/);
  expect(app).toContain("classList.toggle('selected'");
});
