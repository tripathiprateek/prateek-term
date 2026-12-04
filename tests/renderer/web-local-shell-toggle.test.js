'use strict';
/**
 * Settings → General → "Allow local terminals" exists only in the web client:
 * hidden in the markup, revealed and saved only when terminalAPI.isWeb.
 * The server enforces it (tests/unit/web-rpc.test.js). Source-contract test.
 */
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '../../src/renderer');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const app = fs.readFileSync(path.join(root, 'js/app.js'), 'utf8');

test('the section is hidden by default and holds the toggle', () => {
  expect(html).toMatch(/<section class="settings-section hidden" id="settings-web-local-section">[\s\S]*?id="toggle-web-local-shell"[\s\S]*?<\/section>/);
});

test('it is shown and filled only in the web client (unset means on)', () => {
  expect(app).toMatch(/if \(webLocalSection && window\.terminalAPI\.isWeb\) \{\s*webLocalSection\.classList\.remove\('hidden'\);\s*document\.getElementById\('toggle-web-local-shell'\)\.checked = settingsState\.webLocalShell !== false;/);
});

test('it is saved only in the web client', () => {
  expect(app).toMatch(/if \(webLocalEl && window\.terminalAPI\.isWeb\) settingsState\.webLocalShell = webLocalEl\.checked;/);
});
