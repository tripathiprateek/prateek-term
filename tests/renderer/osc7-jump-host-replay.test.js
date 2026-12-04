'use strict';
/**
 * End-to-end replay of the reported bug.
 *
 * Dragging a file onto an SSH tab sitting at /tmp on Lantronix NTC-552 uploaded
 * to the remote HOME instead:
 *   scp: /home/root//pps-vpn-lantronix-ntc-552-….ipk: Read-only file system
 * and the toast read "→ ~/", i.e. the destination was null — tab._remoteCwd had
 * never been set, so the drop fell through to the scp default.
 *
 * Cause: on macOS/Linux sshpass answers the jump hop inside the ProxyCommand's
 * own PTY, so "pi@…'s password:" never reaches the terminal. The pending
 * password entry stayed forever and maybeFireOscInjection()'s gate returned on
 * every chunk for the life of the tab — the cwd reporter was never injected.
 *
 * Passwords are now typed by main (session-manager armPasswords; typing is
 * tested in session-manager.test.js). The renderer keeps only tab._authPending
 * and, on reaching a shell prompt, ends auth and tells main to disarm. This test
 * runs the REAL renderer function, lifted from app.js source (the renderer cannot
 * be required: it is a browser script with DOM globals), and replays the exact
 * byte sequence such a connection produces.
 */

const fs   = require('fs');
const path = require('path');

const APP = fs.readFileSync(
  path.join(__dirname, '../../src/renderer/js/app.js'), 'utf8');

/** Lift a top-level function out of app.js by name, brace-matched. */
function lift(name) {
  const start = APP.indexOf(`function ${name}(`);
  if (start === -1) throw new Error(`${name} not found in app.js`);
  let depth = 0;
  const i = APP.indexOf('{', start);
  for (let j = i; j < APP.length; j++) {
    if (APP[j] === '{') depth++;
    else if (APP[j] === '}' && --depth === 0) return APP.slice(start, j + 1);
  }
  throw new Error(`unbalanced braces in ${name}`);
}

function buildHarness() {
  const fired = [];
  const sent  = [];
  const ended = [];
  const src = `
    ${lift('maybeFireOscInjection')}
    return { onData: (tab, data) => maybeFireOscInjection(tab, data) };
  `;
  // Stubs for the few globals the lifted code touches.
  const fireOscInjection = (tab) => { fired.push(tab._oscWatchBuf); tab._oscInjected = true; };
  const sendOscPhase2    = () => {};
  const window = { terminalAPI: { sendInput: (_id, s) => sent.push(s), endAuth: (id) => ended.push(id) } };
  const setTimeoutStub   = (fn) => { fn(); return 1; };   // run timers inline
  const api = new Function(
    'fireOscInjection', 'sendOscPhase2', 'window', 'setTimeout', 'clearTimeout', src,
  )(fireOscInjection, sendOscPhase2, window, setTimeoutStub, () => {});
  return { ...api, fired, sent, ended };
}

/** What the PTY really emits — sshpass ate the jump prompt, so it is absent. */
const MACOS_TRANSCRIPT = [
  "Warning: Permanently added '192.168.1.68' (ED25519) to the list of known hosts.\r\n",
  "root@192.168.2.150's password: ",
  '\r\n',
  'BusyBox v1.31.1 (2025-10-23 04:22:29 UTC) built-in shell (ash)\r\n',
  '\r\n',
  'root@ntc-552:~# ',
];

/** A tab main reported as still authenticating (createTerminal → authPending). */
function newTab() {
  return { protocol: 'ssh', ptyId: 7, _oscWatchBuf: '', _remoteCwd: null, _authPending: true };
}

describe('jump-host tab still gets a cwd reporter', () => {
  test('the injection fires once the shell prompt appears, and main is told auth is over', () => {
    const h = buildHarness();
    const tab = newTab();
    MACOS_TRANSCRIPT.forEach((c) => h.onData(tab, c));

    expect(tab._authPending).toBe(false);
    expect(h.ended).toEqual([7]);          // main disarms the orphaned jump entry
    expect(h.fired).toHaveLength(1);       // was 0 — gate blocked forever
  });

  test('the renderer types nothing itself — main does', () => {
    const h = buildHarness();
    const tab = newTab();
    MACOS_TRANSCRIPT.forEach((c) => h.onData(tab, c));
    h.onData(tab, 'passwd: password updated successfully\r\nroot@ntc-552:~# ');
    expect(h.sent).toEqual([]);
  });

  test('key-auth target behind a password jump host also gets injected', () => {
    // Nothing ever prompts; the first thing seen is the shell.
    const h = buildHarness();
    const tab = newTab();
    h.onData(tab, 'BusyBox v1.31.1 built-in shell (ash)\r\nroot@ntc-552:~# ');
    expect(h.fired).toHaveLength(1);
    expect(h.ended).toEqual([7]);
  });

  test('Windows (no sshpass) — both prompts shown, injection after the shell', () => {
    const h = buildHarness();
    const tab = newTab();
    [
      "pi@192.168.1.68's password: ", '\r\n',
      "root@192.168.2.150's password: ", '\r\n',
      'root@ntc-552:~# ',
    ].forEach((c) => h.onData(tab, c));
    expect(h.fired).toHaveLength(1);
  });

  test('injection is NOT fired while a password is still outstanding', () => {
    // The gate must still hold during authentication — a password prompt ends
    // in ':' and must never be mistaken for a shell prompt.
    const h = buildHarness();
    const tab = newTab();
    h.onData(tab, "Warning: Permanently added '192.168.1.68' (ED25519)\r\n");
    h.onData(tab, "root@192.168.2.150's password: ");
    expect(h.fired).toHaveLength(0);
    expect(h.ended).toEqual([]);
  });

  test('when main already announced auth is over, the prompt injects without re-telling it', () => {
    const h = buildHarness();
    const tab = { ...newTab(), _authPending: false };   // onTerminalAuth cleared it
    h.onData(tab, 'root@ntc-552:~# ');
    expect(h.fired).toHaveLength(1);
    expect(h.ended).toEqual([]);
  });
});
