'use strict';
/**
 * A refused createTerminal (e.g. the web client rejecting a local shell tab)
 * must show its reason in the tab instead of failing silently.
 * Source-contract test, like the other renderer tests.
 */
const fs = require('fs');
const path = require('path');

const source = fs.readFileSync(path.resolve(__dirname, '../../src/renderer/js/app.js'), 'utf8');

test('createTab catches a createTerminal rejection and writes the reason into the tab', () => {
  const block = source.match(/try \{\s*result = await window\.terminalAPI\.createTerminal\(ptyOptions\);\s*\} catch \(err\) \{([\s\S]{0,400}?)\n {4}\}/);
  expect(block).not.toBeNull();
  expect(block[1]).toMatch(/term\.write\([^)]*err\.message/);
  expect(block[1]).toMatch(/state\.tabs\.push\(tab\)/);
  expect(block[1]).toMatch(/return tab;/);
});
