'use strict';
/**
 * Quitting hung forever at 100% CPU, intermittently, AFTER the quit itself had
 * finished (session saved, MCP stopped, every PTY exited).
 *
 * Electron 28 embeds Node 18.18. Its FreeEnvironment drains V8 platform tasks
 * with JavaScript disallowed. If a GC during that teardown finds a dead
 * FinalizationRegistry target, V8 queues the registry's cleanup task; running it
 * throws (JS is disallowed), the task re-queues itself, and DrainTasks never
 * returns. Symbolised sample of the hung process:
 *   node::FreeEnvironment → NodePlatform::DrainTasks
 *     → FinalizationRegistryCleanupTask::RunInternal
 *     → InvokeFinalizationRegistryCleanupFromTask → (throws) → PostTask again
 * Upstream: nodejs/node#47748, fixed by nodejs/node#51290 in Node 20.12 —
 * first shipped in Electron 31 (Node 20.14).
 *
 * The dead targets are not ours to avoid: Node's own https/TLS stack, fetch and
 * AbortSignal.timeout all register them. With a full GC forced inside
 * FreeEnvironment, Electron 28 hung for AbortSignal.timeout, fetch with or
 * without a signal, and a plain https.get — and the real app hung with the
 * update check rewritten to use no signal at all.
 *
 * So main.js ends the process from the 'exit' event, the last JS hook before
 * that teardown, once quit is committed. main.js cannot be loaded under Jest;
 * this checks its source.
 */

const fs = require('fs');
const path = require('path');

const MAIN = fs.readFileSync(path.join(__dirname, '../../src/main/main.js'), 'utf8');
const ELECTRON_MAJOR = Number(require('electron/package.json').version.split('.')[0]);
const FIRST_FIXED_ELECTRON = 31;

// The body of the named function, up to the closing brace at column 0.
const fnBody = (name) => {
  const m = MAIN.match(new RegExp(`function ${name}\\([^)]*\\) \\{([\\s\\S]*?)\\n\\}`));
  return m ? m[1] : null;
};

describe('quit never enters Node 18\'s FreeEnvironment teardown', () => {
  test('the stopgap exists exactly while Electron embeds an unfixed Node', () => {
    const hasStopgap = fnBody('exitBeforeNodeTeardown') !== null;
    // On Electron >= 31 this fails on purpose: delete exitBeforeNodeTeardown.
    expect({ electron: ELECTRON_MAJOR, hasStopgap })
      .toEqual({ electron: ELECTRON_MAJOR, hasStopgap: ELECTRON_MAJOR < FIRST_FIXED_ELECTRON });
  });

  if (ELECTRON_MAJOR >= FIRST_FIXED_ELECTRON) return;

  test('it ends the process from the \'exit\' event, without running any more JS', () => {
    const body = fnBody('exitBeforeNodeTeardown');
    expect(body).toMatch(/process\.on\(\s*'exit',\s*\(code\)\s*=>\s*process\.reallyExit\(code\)\s*\)/);
  });

  test('it is armed only once, however often will-quit fires', () => {
    expect(fnBody('exitBeforeNodeTeardown')).toMatch(/if \(\w+\) return;/);
  });

  test('will-quit arms it exactly when the quit goes ahead (not while PTY exits are draining)', () => {
    const handler = MAIN.match(/app\.on\('will-quit', \(event\) => \{([\s\S]*?)\n\}\);/);
    expect(handler).not.toBeNull();
    const [beforeDrain] = handler[1].split('event.preventDefault()');
    expect(beforeDrain).toMatch(/if \(quitDrained \|\| !exitTracker\.pending\) \{[\s\S]*exitBeforeNodeTeardown\(\);[\s\S]*return;[\s\S]*\}/);
  });
});
