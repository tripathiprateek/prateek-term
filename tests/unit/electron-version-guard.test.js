'use strict';
/**
 * Guards for the Electron upgrade.
 *
 *  - The quit-hang stopgap (a forced exit around Electron 28's FreeEnvironment
 *    hang) was removed because the bundled Node now has the fix for
 *    nodejs/node#47748 (Node 20.12+, first shipped in Electron 31). Going back
 *    below Electron 31 would bring the hang back with nothing to catch it.
 *  - Electron 32 removed File.path; the preload gets a dropped file's path from
 *    webUtils.getPathForFile instead.
 */

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '../..');
const pkg = require('../../package.json');
const lock = require('../../package-lock.json');
const PRELOAD = path.join(ROOT, 'src/main/preload.js');

/** The lowest major a semver range like "~45.5.0", "^31.0.0" or "45.5.0" allows. */
const majorOf = (range) => {
  const m = /(\d+)\./.exec(String(range));
  return m ? Number(m[1]) : NaN;
};

test('package.json pins electron at major 31 or later (Node 20.12+, which fixes nodejs/node#47748)', () => {
  const range = pkg.devDependencies.electron || (pkg.dependencies || {}).electron;
  expect(range).toBeDefined();
  expect(majorOf(range)).toBeGreaterThanOrEqual(31);
});

test('the lockfile resolves electron at major 31 or later too', () => {
  const entry = lock.packages && lock.packages['node_modules/electron'];
  expect(entry).toBeDefined();
  expect(majorOf(entry.version)).toBeGreaterThanOrEqual(31);
  expect(majorOf(entry.version)).toBe(majorOf(pkg.devDependencies.electron));
});

test('preload.js takes webUtils from electron and uses webUtils.getPathForFile, not File.path', () => {
  const src = fs.readFileSync(PRELOAD, 'utf8');
  expect(src).toMatch(/const \{[^}]*\bwebUtils\b[^}]*\} = require\('electron'\)/);
  expect(src).toMatch(/getPathForFile: \(file\) => webUtils\.getPathForFile\(file\)/);
});

test('terminalAPI.getPathForFile hands the File to webUtils.getPathForFile and returns its answer', () => {
  const exposed = {};
  const getPathForFile = jest.fn(() => '/Users/me/firmware.bin');
  jest.isolateModules(() => {
    jest.doMock('electron', () => ({
      contextBridge: { exposeInMainWorld: (name, api) => { exposed[name] = api; } },
      ipcRenderer: { invoke: jest.fn(), send: jest.fn(), on: jest.fn(), removeListener: jest.fn(), sendSync: jest.fn() },
      webUtils: { getPathForFile },
    }));
    require(PRELOAD);
  });
  jest.dontMock('electron');
  expect(typeof exposed.terminalAPI.getPathForFile).toBe('function');
  const file = { name: 'firmware.bin' };
  expect(exposed.terminalAPI.getPathForFile(file)).toBe('/Users/me/firmware.bin');
  expect(getPathForFile).toHaveBeenCalledWith(file);
});
