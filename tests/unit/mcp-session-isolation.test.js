'use strict';
/**
 * tests/unit/mcp-session-isolation.test.js
 *
 * The MCP bridge must NOT hijack UI-spawned terminal sessions. A user's live
 * SSH tab is NOT the MCP's tab — sharing them causes the AI to write
 * sentinel markers (MTERM_DONE_<hash>) and inject commands into the user's
 * terminal mid-session.
 *
 * This suite pins the isolation contract:
 *   • main.js must NOT call bridge.ensureBuf on UI-spawned PTYs
 *   • main.js must NOT call bridge.appendOutput on UI-spawned PTYs
 *   • bridge.appendOutput, when called on an un-registered session, is a no-op
 *   • MCP spawns its own sessions via spawnPtyForBridge (separate entry point)
 */

const fs   = require('fs');
const path = require('path');

const MAIN_JS   = path.resolve(__dirname, '../../src/main/main.js');
const BRIDGE_JS = path.resolve(__dirname, '../../src/main/http-bridge.js');

let mainSource, bridgeSource;
beforeAll(() => {
  mainSource   = fs.readFileSync(MAIN_JS, 'utf8');
  bridgeSource = fs.readFileSync(BRIDGE_JS, 'utf8');
});

describe('UI-spawned PTYs are NOT exposed to MCP', () => {
  // Window tabs are spawned by session-manager.js, which has no handle on the
  // bridge at all — the strongest form of "never registered". The MCP bridge's
  // own sessions are spawned in main.js (spawnPtyForBridge, tested below).
  const CORE_JS = path.resolve(__dirname, '../../src/main/session-manager.js');
  let coreSource;
  beforeAll(() => { coreSource = fs.readFileSync(CORE_JS, 'utf8'); });

  test('the module that spawns window tabs cannot reach the bridge', () => {
    expect(coreSource).not.toMatch(/http-bridge|bridge\.(ensureBuf|appendOutput)\(/);
  });

  test('main.js spawns window tabs only through the session manager', () => {
    expect(mainSource).toMatch(/ipcMain\.handle\('terminal:create'[\s\S]{0,400}sessions\.create\(event\.sender, spec\)/);
  });

  test('the reason UI PTYs are not bridged is documented where they are spawned', () => {
    expect(coreSource).toMatch(/NOT registered with the MCP bridge/);
  });
});

describe('MCP-spawned PTYs DO register with the bridge (spawnPtyForBridge)', () => {
  test('spawnPtyForBridge calls bridge.ensureBuf and appendOutput', () => {
    const fnMatch = mainSource.match(/function spawnPtyForBridge[\s\S]{0,2000}/);
    expect(fnMatch).toBeTruthy();
    expect(fnMatch[0]).toMatch(/bridge\.ensureBuf\(id\)/);
    expect(fnMatch[0]).toMatch(/bridge\.appendOutput\(id,/);
  });
});

describe('bridge.appendOutput is no-op for unregistered sessions (defense in depth)', () => {
  test('appendOutput early-returns when outputBuffers does not have the key', () => {
    // Belt + suspenders: even if something calls appendOutput for a UI id,
    // the bridge drops it silently. This keeps the isolation even if a future
    // commit accidentally re-adds the call in main.js.
    const bridge = require('../../src/main/http-bridge');
    bridge.appendOutput('ui-window-tab-7', 'typed in a window tab');
    // Never registered, so nothing was kept: ensureBuf creates it empty now.
    expect(bridge.ensureBuf('ui-window-tab-7').buf).toBe('');
  });
});
