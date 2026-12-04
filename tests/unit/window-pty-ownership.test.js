'use strict';
/**
 * A window must only tear down the PTYs IT owns.
 *
 * createWindow() registered `mainWindow.on('closed')` with a loop over
 * `terminals` — the process-wide map of EVERY pty — killing all of them.
 * Closing the first window therefore SIGHUP'd the shell in every torn-off
 * window, plus every MCP bridge session. Secondary windows registered no
 * cleanup at all, so closing one orphaned its pty until app quit.
 *
 * app.on('window-all-closed') already quits the app, so the mass kill only
 * ever ran while other windows were still open — precisely when it did harm.
 */

const fs = require('fs');
const path = require('path');
const mainSource = fs.readFileSync(path.resolve(__dirname, '../../src/main/main.js'), 'utf8');
// Ownership bookkeeping moved to session-manager.js; its behaviour is tested in
// session-manager.test.js. These check main.js still wires every window to it.
const coreSource = fs.readFileSync(path.resolve(__dirname, '../../src/main/session-manager.js'), 'utf8');

describe('window close kills only that window\'s PTYs', () => {
  test('no WINDOW-close handler kills every terminal in the process', () => {
    // Reaping everything is correct at app quit; doing it when one window of
    // several closes is what killed other windows' sessions.
    const closeHandlers = mainSource.match(/\.on\('closed'[\s\S]{0,400}?\n  \}\)/g) || [];
    for (const h of closeHandlers) {
      expect(h).not.toContain('terminals.clear()');
      expect(h).not.toMatch(/of terminals\) term\.kill/);
    }
  });

  test('everything IS reaped at app quit, so nothing outlives the app', () => {
    const quit = mainSource.match(/app\.on\('will-quit'[\s\S]{0,600}?\n\}\);/);
    expect(quit).not.toBeNull();
    expect(quit[0]).toContain('sessions.killAll()');
    expect(quit[0]).toMatch(/of scpTransfers\)[\s\S]{0,60}kill\(\)/);
  });

  test('cleanup is scoped by the closing window\'s webContents id', () => {
    // The id-matching itself is a behaviour test in session-manager.test.js.
    const fn = mainSource.match(/function closeWindowTerminals\([\s\S]{0,900}?\n}/);
    expect(fn).not.toBeNull();
    expect(fn[0]).toContain('sessions.closeOwner(wcId)');
  });

  test('every window registers the cleanup, not just the first one', () => {
    // Secondary (torn-off) windows previously had none, orphaning their PTYs.
    const fn = mainSource.match(/function createNewWindow\(opts = \{\}\)[\s\S]*?\n  return win;/);
    expect(fn).not.toBeNull();
    expect(fn[0]).toMatch(/win\.on\('closed'/);
    expect(fn[0]).toContain('closeWindowTerminals');
  });

  test('the webContents id is captured BEFORE close — it is unreadable after', () => {
    const fn = mainSource.match(/function createNewWindow\(opts = \{\}\)[\s\S]*?\n  return win;/)[0];
    expect(fn.indexOf('const wcId = win.webContents.id'))
      .toBeLessThan(fn.indexOf("win.on('closed'"));
  });

  test('ownership lives in one place: main.js keeps no parallel owner state', () => {
    // A second copy of the owner maps is how close-cleanup and adoption drift apart.
    expect(mainSource).not.toMatch(/terminalOwners|terminalOwnerIds|terminalIdCounter|handoff\./);
    expect(mainSource).toMatch(/createSessionManager\(\{ spawn: spawnTracked/);
  });

  test('a released (mid-tear-off) PTY belongs to no window, so no close kills it', () => {
    // Behaviour: session-manager.test.js "a released terminal belongs to no window".
    expect(mainSource).toMatch(/ipcMain\.on\('terminal:release',[^\n]*sessions\.release\(id\)/);
  });

  test('a closing window drops its queued auto-connect profile', () => {
    expect(mainSource).toMatch(/pendingAutoConnect\.delete\(wcId\)/);
  });
});

describe('adopting a PTY that has already exited', () => {
  test('the held backlog is replayed even when the PTY is gone', () => {
    // Its dying output explains WHY it died; dropping it leaves a blank window.
    const adopt = coreSource.match(/function adopt\(owner, id\) \{[\s\S]*?\n  \}/)[0];
    expect(adopt.indexOf('handoff.end(id)')).toBeLessThan(adopt.indexOf('terminals.has(id)'));
    expect(mainSource).toMatch(/ipcMain\.handle\('terminal:adopt',[^\n]*sessions\.adopt\(event\.sender, id\)/);
  });

  test('a failed adopt still reports it so the renderer can show the exit state', () => {
    // Behaviour: session-manager.test.js "adopting a terminal that already exited fails cleanly".
    const adopt = coreSource.match(/function adopt\(owner, id\) \{[\s\S]*?\n  \}/)[0];
    expect(adopt).toMatch(/success: false/);
  });
});
