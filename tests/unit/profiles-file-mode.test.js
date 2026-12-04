'use strict';
// The desktop profiles file holds saved SSH passwords, so it must be owner-only (0600) like the web store's,
// including a file an older version already wrote as 0644 (writeFileSync's mode only applies on create).
const fs = require('fs');
const path = require('path');

const main = fs.readFileSync(path.join(__dirname, '../../src/main/main.js'), 'utf8');
const body = main.slice(main.indexOf('function saveProfiles('), main.indexOf("ipcMain.handle('profiles:load'"));

test('saveProfiles writes the profiles file 0600 and tightens an existing one', () => {
  expect(body).toMatch(/writeFileSync\(p, JSON\.stringify\(profiles, null, 2\), \{ encoding: 'utf-8', mode: 0o600 \}\)/);
  expect(body).toMatch(/chmodSync\(p, 0o600\)/);
});

test('its folder is created owner-only', () => {
  expect(body).toMatch(/mkdirSync\(dir, \{ recursive: true, mode: 0o700 \}\)/);
});
