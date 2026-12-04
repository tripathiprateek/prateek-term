'use strict';
/**
 * Password auto-type across a jump host.
 *
 * A jump-host connection produces TWO password prompts:
 *   pi@192.168.1.68's password:      <- jump host
 *   root@192.168.2.140's password:   <- target
 *
 * The old implementation held ONE password and fired on the first text matching
 * /password/i, so it typed the TARGET password into the JUMP prompt — the wrong
 * secret sent to the wrong host — and then had nothing left for the target.
 * Reproduced on Windows, where there is no sshpass so the jump prompt is
 * actually shown rather than answered behind the scenes.
 *
 * Mirrors the renderer's logic (renderer code cannot be required directly), and
 * the source-contract tests below keep the two in step.
 */

const fs   = require('fs');
const path = require('path');

// The only implementation. Main builds and answers the queue for window tabs
// and MCP sessions alike; the renderer holds no passwords and no copy of this.
const { buildPasswordQueue, answerPasswordPrompt: answer, withStoredSecrets } =
  require('../../src/main/ssh-utils');

const G526 = {
  protocol: 'ssh', host: '192.168.2.140', username: 'root',
  authType: 'password', password: 'TARGETPW',
  proxyEnabled: true, proxyHost: '192.168.1.68',
  proxyUsername: 'pi', proxyPassword: 'JUMPPW',
};

describe('buildPasswordQueue', () => {
  test('a jump-host profile queues jump then target, in ssh prompt order', () => {
    expect(buildPasswordQueue(G526).map((e) => e.who))
      .toEqual(['pi@192.168.1.68', 'root@192.168.2.140']);
  });

  test('no jump host → just the target', () => {
    const q = buildPasswordQueue({ ...G526, proxyEnabled: false });
    expect(q.map((e) => e.who)).toEqual(['root@192.168.2.140']);
  });

  test('key auth on the target still queues the jump password', () => {
    const q = buildPasswordQueue({ ...G526, authType: 'key', password: '' });
    expect(q.map((e) => e.who)).toEqual(['pi@192.168.1.68']);
  });

  test('a key-based jump host queues nothing for it', () => {
    const q = buildPasswordQueue({ ...G526, proxyPassword: '', proxyPemFile: '/k' });
    expect(q.map((e) => e.who)).toEqual(['root@192.168.2.140']);
  });

  test('non-ssh protocols and junk input yield an empty queue', () => {
    expect(buildPasswordQueue({ ...G526, protocol: 'telnet' })).toEqual([]);
    expect(buildPasswordQueue(null)).toEqual([]);
    expect(buildPasswordQueue(undefined)).toEqual([]);
  });

  test('a host with no username matches on host alone', () => {
    const q = buildPasswordQueue({ ...G526, username: '', proxyEnabled: false });
    expect(q[0].who).toBe('192.168.2.140');
  });
});

describe('answering the prompts', () => {
  test('each host gets ITS OWN password — the reported bug', () => {
    const q = buildPasswordQueue(G526);
    expect(answer(q, "pi@192.168.1.68's password: ")).toBe('JUMPPW');
    expect(answer(q, "root@192.168.2.140's password: ")).toBe('TARGETPW');
    expect(q).toHaveLength(0);
  });

  test('matching is by host, not by position', () => {
    // The jump prompt arrives first (it has to — the jump hop carries the
    // target's traffic), and must be answered with the JUMP password even
    // though a target entry is also queued.
    const q = buildPasswordQueue(G526);
    expect(answer(q, "pi@192.168.1.68's password: ")).toBe('JUMPPW');
    expect(q.map((e) => e.who)).toEqual(['root@192.168.2.140']);
  });

  test('the target password is never sent to the jump host', () => {
    const q = buildPasswordQueue(G526);
    expect(answer(q, "pi@192.168.1.68's password: ")).not.toBe('TARGETPW');
  });

  test('single-hop still answers a differently-worded prompt', () => {
    // Some servers say "Password:" with no user@host at all.
    const q = buildPasswordQueue({ ...G526, proxyEnabled: false });
    expect(answer(q, 'Password: ')).toBe('TARGETPW');
  });

  test('the single-hop guess only answers a bare "Password:" line, never sudo or passwd', () => {
    // A queue still armed after login (key auth accepted, a prompt regex the
    // renderer does not recognise) must not hand the SSH password to sudo.
    for (const prompt of ['[sudo] password for root: ', 'Current password: ', 'Enter new UNIX password: ',
      'Last login: change your password\r\nroot@ntc-502:~# ']) {
      const q = buildPasswordQueue({ ...G526, proxyEnabled: false });
      expect(answer(q, prompt)).toBeNull();
      expect(q).toHaveLength(1);
    }
    const q = buildPasswordQueue({ ...G526, proxyEnabled: false });
    expect(answer(q, 'Warning: Permanently added host.\r\nPassword: ')).toBe('TARGETPW');
  });

  test('an unrecognised prompt on a MULTI-hop connection sends nothing', () => {
    // Guessing here is what caused the wrong secret to go to the wrong host.
    const q = buildPasswordQueue(G526);
    expect(answer(q, 'Enter passphrase for key: ')).toBeNull();
    expect(q).toHaveLength(2);
  });

  test('non-password output is ignored', () => {
    const q = buildPasswordQueue(G526);
    expect(answer(q, 'Warning: Permanently added ...')).toBeNull();
    expect(q).toHaveLength(2);
  });
});

describe('renderer source contract: it holds no passwords', () => {
  // Main types saved passwords (session-manager armPasswords) so a browser
  // renderer never has to receive them. The renderer keeps only a flag.
  const app = fs.readFileSync(path.join(__dirname, '../../src/renderer/js/app.js'), 'utf8');

  test('no copy of the queue and nothing that types a password', () => {
    expect(app).not.toContain('function buildPasswordQueue');
    expect(app).not.toMatch(/_pwdQueue|_pwdBuf|_pendingPassword/);
    expect(app).not.toMatch(/\.password \+ '\\r'/);
  });

  test('it tells main which stored profile to type for, and learns when auth is over', () => {
    // Both spawn paths: a new tab and a reconnect.
    expect(app.match(/profileId: [^\n]*connectionProfile\.id/g)).toHaveLength(2);
    expect(app).toMatch(/tab\._authPending = !!result\.authPending/);
    expect(app).toContain('window.terminalAPI.onTerminalAuth(');
  });

  test('OSC injection waits until authentication is over', () => {
    expect(app).toContain('if (tab._authPending) return;');
  });

  test('a torn-off tab keeps waiting if main is still authenticating', () => {
    expect(app).toMatch(/tab\._authPending = !!\(adopted && adopted\.authPending\)/);
  });
});

describe('stored secrets fill in what the browser never holds', () => {
  const stored = { ...G526 };
  const fromBrowser = { ...G526, password: '', proxyPassword: '' };

  test('missing passwords come from the stored profile', () => {
    const merged = withStoredSecrets(fromBrowser, stored);
    expect(buildPasswordQueue(merged).map((e) => e.password)).toEqual(['JUMPPW', 'TARGETPW']);
  });

  test('a password typed into the form for this connection wins over the stored one', () => {
    const merged = withStoredSecrets({ ...fromBrowser, password: 'JUST-TYPED' }, stored);
    expect(merged.password).toBe('JUST-TYPED');
    expect(merged.proxyPassword).toBe('JUMPPW');
  });

  test('a stored password is never filled in for a different host, port or user', () => {
    // profileId and the profile both come from the renderer — a browser, in the
    // web client. Pointing a real id at another host must not exfiltrate the
    // stored secret, and neither may editing a profile's host and connecting.
    for (const other of [{ host: 'evil.example' }, { username: 'admin' }, { port: 2222 }]) {
      const merged = withStoredSecrets({ ...fromBrowser, ...other }, stored);
      expect(merged.password).toBeFalsy();
      expect(buildPasswordQueue(merged).map((e) => e.kind)).not.toContain('target');
    }
  });

  test('the jump password is only filled in for the same jump host and user', () => {
    expect(withStoredSecrets({ ...fromBrowser, proxyHost: 'evil.example' }, stored).proxyPassword).toBeFalsy();
    expect(withStoredSecrets({ ...fromBrowser, proxyUsername: 'admin' }, stored).proxyPassword).toBeFalsy();
    expect(withStoredSecrets(fromBrowser, stored).proxyPassword).toBe('JUMPPW');
  });

  test('no stored profile (a quick connect): the passed profile is used as-is', () => {
    expect(withStoredSecrets(G526, null)).toEqual(G526);
    expect(withStoredSecrets(null, stored)).toBeNull();
  });

  test('it never mutates either profile', () => {
    const a = { ...fromBrowser };
    const b = { ...stored };
    withStoredSecrets(a, b);
    expect(a).toEqual(fromBrowser);
    expect(b).toEqual(stored);
  });
});

describe('window tabs: main builds the queue from the stored profile', () => {
  const main = fs.readFileSync(path.join(__dirname, '../../src/main/main.js'), 'utf8');
  const preload = fs.readFileSync(path.join(__dirname, '../../src/main/preload.js'), 'utf8');

  test('terminal:create looks the profile up by id and arms the session', () => {
    const create = main.match(/ipcMain\.handle\('terminal:create'[\s\S]{0,800}?\n\}\);/);
    expect(create).not.toBeNull();
    expect(create[0]).toMatch(/passwordQueueFor\(options\.connectionProfile, options\.profileId\)/);
    expect(create[0]).toMatch(/authPending:/);
    expect(main).toMatch(/function passwordQueueFor[\s\S]{0,400}withStoredSecrets\(/);
  });

  test('the renderer\'s "shell prompt reached" signal disarms the session', () => {
    expect(main).toMatch(/ipcMain\.on\('terminal:auth-done',[^\n]*sessions\.endAuth\(id\)/);
    expect(preload).toMatch(/endAuth:[^\n]*'terminal:auth-done'/);
    expect(preload).toMatch(/onTerminalAuth:[\s\S]{0,200}'terminal:auth'/);
  });
});

describe('the MCP bridge uses the same queue, not its own single password', () => {
  const read = (f) => fs.readFileSync(path.join(__dirname, '../../', f), 'utf8');

  test('nothing anywhere still holds one password for all hops', () => {
    // http-bridge passed _pendingPassword (target only) and main.js answered
    // the first /password/i match with it — the same bug as the renderer's,
    // in a second subsystem.
    for (const f of ['src/main/main.js', 'src/main/http-bridge.js', 'src/renderer/js/app.js']) {
      expect(read(f)).not.toContain('_pendingPassword');
    }
  });

  test('the bridge forwards the whole profile so both hops are covered', () => {
    expect(read('src/main/http-bridge.js')).toContain('_pwdProfile: profile');
  });

  test('MCP sessions are typed for by the same armPasswords, so they disarm too', () => {
    // The bridge used to keep its own loop with no disarm: a key login that never
    // prompted left the stored password armed, to be typed into the shell the
    // next time any output said "password". armPasswords disarms after the last
    // password or a safety timeout (behaviour: session-manager.test.js).
    const fn = read('src/main/main.js').match(/function spawnPtyForBridge[\s\S]*?\n}\n/)[0];
    expect(fn).toMatch(/armPasswords\(term, buildPasswordQueue\(options\._pwdProfile\)/);
    expect(fn).toMatch(/term\.onData\(\(data\) => auth\.feed\(data\)\)/);
    expect(fn).not.toMatch(/answerPasswordPrompt\(|pwdQueue|pwdBuf/);
    // An exit cancels the safety timer.
    expect(fn).toMatch(/term\.onExit\([\s\S]*auth\.cancel\(\)/);
  });

  test('window tabs and MCP sessions share one queue builder, so they cannot drift', () => {
    // There used to be a renderer mirror of buildPasswordQueue; it is gone, and
    // both paths in main call the ssh-utils one.
    expect(buildPasswordQueue(G526).map((e) => e.who))
      .toEqual(['pi@192.168.1.68', 'root@192.168.2.140']);
    expect(read('src/renderer/js/app.js')).not.toContain('function buildPasswordQueue');
    expect(read('src/main/main.js').match(/buildPasswordQueue\(/g).length).toBeGreaterThanOrEqual(2);
  });
});

// ---------------------------------------------------------------------------
// A queue entry whose prompt NEVER appears must not strand the queue
// ---------------------------------------------------------------------------
/**
 * On macOS/Linux the jump hop is answered by sshpass *inside the ProxyCommand's
 * own PTY* (ssh-utils.js buildJumpHostProxyCommand), so "pi@…'s password:" is
 * never written to the terminal we watch. Only the target prompts.
 *
 * The queue therefore shrank by one and kept the jump entry forever. Two
 * consequences, one reported and one found while investigating it:
 *
 *  1. maybeFireOscInjection() gates on `_pwdQueue.length`, so a permanently
 *     non-empty queue blocked the OSC 7 cwd reporter for the life of the tab.
 *     tab._remoteCwd stayed null and drag-drop SCP fell back to the remote home
 *     — uploading to /home/root on a read-only rootfs instead of the cwd.
 *  2. With exactly one entry left, the "single unambiguous hop" fallback made
 *     ANY later output containing the word "password" auto-type the JUMP HOST's
 *     password into the already-logged-in target shell.
 */
describe('a hop answered out-of-band never strands the queue', () => {
  test('macOS jump host: answering the target empties the queue', () => {
    // sshpass swallowed the jump prompt — it never reaches us.
    const q = buildPasswordQueue(G526);
    expect(answer(q, "root@192.168.2.140's password: ")).toBe('TARGETPW');
    // Was length 1 (the orphaned jump entry) → OSC 7 injection blocked forever.
    expect(q).toHaveLength(0);
  });

  test('the orphan is never auto-typed into the logged-in shell', () => {
    const q = buildPasswordQueue(G526);
    answer(q, "root@192.168.2.140's password: ");
    // Anything at all afterwards that merely mentions "password".
    for (const line of [
      'Last login: changing your password is recommended',
      '$ grep -r password /etc/config',
      'passwd: password updated successfully',
    ]) {
      expect(answer(q, line)).toBeNull();
    }
  });

  test('a jump hop is never answered by the single-hop fallback', () => {
    // Target uses key auth, so only the jump entry is queued — and on macOS its
    // prompt never appears either. A stray "password" in output must not type it.
    const q = buildPasswordQueue({ ...G526, authType: 'key', password: '' });
    expect(q.map((e) => e.who)).toEqual(['pi@192.168.1.68']);
    expect(answer(q, 'Enter password for the database: ')).toBeNull();
  });

  test('Windows still works — both prompts really are shown there', () => {
    // No sshpass on Windows, so ssh prompts for both hops in order.
    const q = buildPasswordQueue(G526);
    expect(answer(q, "pi@192.168.1.68's password: ")).toBe('JUMPPW');
    expect(answer(q, "root@192.168.2.140's password: ")).toBe('TARGETPW');
    expect(q).toHaveLength(0);
  });

  test('a genuine single-hop prompt is still answered', () => {
    const q = buildPasswordQueue({ ...G526, proxyEnabled: false });
    expect(answer(q, 'Password: ')).toBe('TARGETPW');
  });
});

describe('renderer: reaching a shell prompt ends authentication', () => {
  const app = fs.readFileSync(path.join(__dirname, '../../src/renderer/js/app.js'), 'utf8');

  test('the OSC gate cannot be blocked forever: a shell prompt ends auth and disarms main', () => {
    // Password prompts end in ':' so they never match the shell-prompt regex —
    // an interactive prompt therefore proves auth is done. Main is told, so a
    // stranded entry (sshpass answered the jump hop) can never be typed later.
    const fn = app.match(/function maybeFireOscInjection\(tab, data\)[\s\S]{0,2600}/);
    expect(fn).not.toBeNull();
    expect(fn[0]).toMatch(/if \(atPrompt && tab\._authPending\) \{\s*tab\._authPending = false;\s*window\.terminalAPI\.endAuth\(tab\.ptyId\);/);
  });

  test('auth is ended BEFORE the gate that reads it', () => {
    const fn = app.match(/function maybeFireOscInjection\(tab, data\)[\s\S]{0,2600}/)[0];
    const clear = fn.indexOf('tab._authPending = false');
    const gate  = fn.indexOf('if (tab._authPending) return;');
    expect(clear).toBeGreaterThan(-1);   // not vacuous: both must be present
    expect(gate).toBeGreaterThan(-1);
    expect(clear).toBeLessThan(gate);
  });
});
