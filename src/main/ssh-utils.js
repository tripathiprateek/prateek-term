/**
 * ssh-utils.js — Pure SSH/SCP/SFTP command-building utilities.
 *
 * Extracted from main.js so they can be unit-tested without Electron.
 * No electron imports — plain Node.js only.
 */

'use strict';

const fs     = require('fs');
const os     = require('os');
const path   = require('path');
const crypto = require('crypto');
const { execSync } = require('child_process');

// PATH-lookup command: `where` on Windows, `which` everywhere else.
const WHICH_CMD = process.platform === 'win32' ? 'where' : 'which';

// ---------------------------------------------------------------------------
// SSH_ASKPASS-based password injection
// ---------------------------------------------------------------------------

/**
 * Write a temporary shell helper script that prints the password to stdout.
 * SSH calls this script (via SSH_ASKPASS) when it needs the password,
 * completely bypassing sshpass and any nested-PTY issues.
 *
 * The script is written to a system temp directory with mode 0700.
 * Callers must delete it after the SSH process exits (see _cleanupFiles).
 */
function writeAskpassScript(password) {
  // Escape single quotes for safe embedding in a single-quoted shell string:
  //   '   →   '\''   (end quote, escaped quote, start quote)
  const escaped = password.replace(/'/g, "'\\''");
  const script  = `#!/bin/sh\nprintf '%s' '${escaped}'\n`;
  const tmpPath = path.join(
    os.tmpdir(),
    `ptterm_ap_${crypto.randomBytes(8).toString('hex')}`
  );
  fs.writeFileSync(tmpPath, script, { mode: 0o700 });
  return tmpPath;
}

/**
 * Wrap an SSH command to use SSH_ASKPASS for password injection.
 *
 * This is the preferred approach over sshpass when running inside node-pty
 * because sshpass creates its own inner PTY to intercept SSH prompts, which
 * conflicts with node-pty's outer PTY and causes the password to be injected
 * at the wrong moment (sshpass exit code 5 — "wrong password" — even when
 * the password is correct).
 *
 * SSH_ASKPASS_REQUIRE=force (OpenSSH ≥ 8.4) makes SSH call the helper script
 * regardless of whether a controlling terminal is present.
 *
 * Returns { command, args, env, _cleanupFiles } where _cleanupFiles is an
 * array of temp file paths that must be deleted after the PTY exits.
 */
function wrapWithAskpass(command, args, profile) {
  if (!profile.password || profile.pemFile) {
    return { command, args, env: {}, _cleanupFiles: [] };
  }
  const askpassScript = writeAskpassScript(profile.password);
  return {
    command,
    args,
    env: {
      SSH_ASKPASS:         askpassScript,
      SSH_ASKPASS_REQUIRE: 'force',
    },
    _cleanupFiles: [askpassScript],
  };
}

// ---------------------------------------------------------------------------
// sshpass detection
// ---------------------------------------------------------------------------

/**
 * Return true if sshpass is installed and executable.
 * Checks common Homebrew paths (Intel + Apple Silicon) and /usr/bin.
 */
const SSHPASS_CANDIDATES = [
  '/opt/homebrew/bin/sshpass', // Apple Silicon Homebrew
  '/usr/local/bin/sshpass',    // Intel Homebrew
  '/usr/bin/sshpass',
];

/**
 * Return the full path to sshpass, or null if not installed.
 * Returning the full path avoids PATH-lookup issues when the PTY env
 * differs from the login shell env (e.g. Dock launch on macOS).
 */
function findSshpass() {
  for (const p of SSHPASS_CANDIDATES) {
    try { fs.accessSync(p, fs.constants.X_OK); return p; } catch { /* try next */ }
  }
  try {
    const p = execSync(`${WHICH_CMD} sshpass`, { stdio: ['ignore', 'pipe', 'ignore'] })
      .toString().trim().split(/\r?\n/)[0];
    if (p) return p;
  } catch { /* not found */ }
  return null;
}

function isSshpassAvailable() {
  return findSshpass() !== null;
}

/**
 * Wrap a command with sshpass if password auth is used AND sshpass is available.
 * Falls back to running ssh directly so the user gets an interactive prompt.
 *
 * Uses -p (direct argument) rather than -e (env var) so the password is reliably
 * delivered even when the PTY env chain doesn't propagate SSHPASS correctly
 * (a known issue with Electron IPC → node-pty on macOS). The full path to
 * sshpass is used to avoid PATH-lookup failures when launched from the Dock.
 */
function wrapWithSshpass(command, args, profile) {
  const sshpassPath = profile.password ? findSshpass() : null;
  if (sshpassPath) {
    return {
      command: sshpassPath,
      args: ['-p', profile.password, command, ...args],
      env: {},
    };
  }
  return { command, args, env: {} };
}

// ---------------------------------------------------------------------------
// Cloudflare Access (cloudflared) detection
// ---------------------------------------------------------------------------

/**
 * Common installation paths for the cloudflared binary.
 * Checked in order; falls back to PATH lookup via `which`.
 */
const CLOUDFLARED_CANDIDATES = [
  '/opt/homebrew/bin/cloudflared',  // Apple Silicon Homebrew
  '/usr/local/bin/cloudflared',     // Intel Homebrew
  '/usr/bin/cloudflared',
  '/usr/local/sbin/cloudflared',
];

/**
 * Return the full path to cloudflared and its version, or null if not found.
 * Runs `cloudflared version` to confirm the binary is executable.
 */
function findCloudflared(overridePath) {
  const candidates = overridePath
    ? [overridePath, ...CLOUDFLARED_CANDIDATES]
    : CLOUDFLARED_CANDIDATES;

  for (const p of candidates) {
    try {
      fs.accessSync(p, fs.constants.X_OK);
      const ver = execSync(`"${p}" version 2>&1`, { stdio: 'pipe', timeout: 4000 })
        .toString().trim().split('\n')[0];
      return { path: p, version: ver };
    } catch { /* try next */ }
  }
  // PATH fallback
  try {
    const p = execSync(`${WHICH_CMD} cloudflared`, { stdio: ['ignore', 'pipe', 'ignore'] })
      .toString().trim().split(/\r?\n/)[0];
    if (p) {
      const ver = execSync(`"${p}" version 2>&1`, { stdio: 'pipe', timeout: 4000 })
        .toString().trim().split('\n')[0];
      return { path: p, version: ver };
    }
  } catch { /* not found */ }
  return null;
}

/**
 * Build the ProxyCommand flag for Cloudflare Access SSH.
 * Returns an array of SSH flags to append: ['-o', 'ProxyCommand=...'].
 *
 * Quoting: the ProxyCommand value is passed as a single -o argument.
 * SSH splits it at the first `=` — the value after `=` is the command.
 * cloudflared binary path must not contain spaces (Homebrew paths never do).
 */
function buildCloudflareProxyFlags(cloudflaredBin, hostname) {
  const bin = cloudflaredBin || 'cloudflared';
  return ['-o', `ProxyCommand=${bin} access ssh --hostname %h`];
}

/**
 * Build the ProxyCommand flag for SSH jump-host tunnelling.
 * Returns ['-o', 'ProxyCommand=...'] or [] if proxyEnabled is false/absent.
 *
 * The inner SSH command always uses StrictHostKeyChecking=no +
 * UserKnownHostsFile=/dev/null because embedded devices (routers, RPi on
 * eth0) frequently have changing host keys that would block unattended tunnels.
 *
 * Auth precedence:
 *   1. proxyPemFile → ssh -i KEY -o IdentitiesOnly=yes ...
 *   2. proxyPassword → sshpass -p PASS ssh ...  (requires sshpass on PATH)
 *   3. none / agent  → ssh ...  (uses ssh-agent or interactive prompt)
 */
function buildJumpHostProxyCommand(profile) {
  if (!profile.proxyEnabled) return [];
  const jHost = profile.proxyHost || '';
  if (!jHost) return [];

  const jPort = profile.proxyPort && profile.proxyPort !== 22
    ? ['-p', String(profile.proxyPort)] : [];
  const jUser = profile.proxyUsername
    ? `${profile.proxyUsername}@${jHost}`
    : jHost;
  const strictOpts = [
    '-o', 'StrictHostKeyChecking=no',
    '-o', 'UserKnownHostsFile=/dev/null',
  ];

  let innerParts;
  if (profile.proxyPemFile) {
    const resolvedPem = String(profile.proxyPemFile)
      .replace(/^~(?=$|\/|\\)/, process.env.HOME || '~');
    innerParts = [
      'ssh', '-i', resolvedPem, '-o', 'IdentitiesOnly=yes',
      ...strictOpts, ...jPort, '-W', '%h:%p', jUser,
    ];
  } else if (profile.proxyPassword) {
    // Password jump: force password-only auth. Without this the inner ssh tries
    // publickey FIRST, which queries the SSH agent — and a stale/wedged agent
    // socket (common on macOS: the socket outlives the process) makes ssh block
    // forever, so the tunnel never relays the target's banner and the outer
    // connection dies with "timed out during banner exchange".
    const forcePassword = [
      '-o', 'PreferredAuthentications=password',
      '-o', 'PubkeyAuthentication=no',
      '-o', 'IdentityAgent=none',
    ];
    const sshpassPath = findSshpass();
    if (sshpassPath) {
      innerParts = [
        sshpassPath, '-p', profile.proxyPassword,
        'ssh', ...forcePassword, ...strictOpts, ...jPort, '-W', '%h:%p', jUser,
      ];
    } else {
      // No sshpass on this machine — ALWAYS the case on Windows, where no port
      // of it exists and SSHPASS_CANDIDATES only lists Unix paths. This used to
      // fall back to the literal string 'sshpass', which ssh then tried to
      // exec: "CreateProcessW failed error:2" / "posix_spawnp: No such file or
      // directory", with nothing pointing at the real cause.
      //
      // Plain ssh -W instead: it prompts for the jump-host password on the
      // console (ssh reads passwords from the tty, not from stdin, and stdin
      // here is the tunnel), so the connection is merely interactive rather
      // than broken. The saved password cannot be injected without sshpass.
      innerParts = ['ssh', ...forcePassword, ...strictOpts, ...jPort, '-W', '%h:%p', jUser];
    }
  } else {
    innerParts = ['ssh', ...strictOpts, ...jPort, '-W', '%h:%p', jUser];
  }

  return ['-o', `ProxyCommand=${innerParts.join(' ')}`];
}

// ---------------------------------------------------------------------------
// SSH flag building
// ---------------------------------------------------------------------------

/**
 * Build common SSH flags shared by ssh, sftp, and scp commands.
 *
 * Key algorithm decisions (see inline comments):
 *  - HostKeyAlgorithms=+ssh-rsa   re-enables ssh-rsa for older network gear
 *  - PubkeyAcceptedAlgorithms=+ssh-rsa  (renamed from PubkeyAcceptedKeyTypes in 8.5+)
 *  - ssh-dss is NOT included — fully removed in OpenSSH 8.8+
 *  - KexAlgorithms=+diffie-hellman-group14-sha1 NOT included — broken in 8.7+
 */
function buildCommonSSHFlags(profile) {
  const flags = [];

  flags.push('-o', 'ConnectTimeout=15');

  if (!profile.strictHostOff) {
    flags.push('-o', 'StrictHostKeyChecking=accept-new');
  }

  // Re-enable ssh-rsa only (NOT ssh-dss — removed in OpenSSH 8.8+).
  flags.push('-o', 'HostKeyAlgorithms=+ssh-rsa');
  flags.push('-o', 'PubkeyAcceptedAlgorithms=+ssh-rsa'); // renamed from PubkeyAcceptedKeyTypes in 8.5+

  // When a password is set (sshpass path), force keyboard-interactive first then
  // password. Without this, OpenSSH tries publickey first — sshpass then intercepts
  // the wrong prompt and the connection fails with exit code 1.
  // Teltonika / BusyBox devices typically advertise keyboard-interactive only.
  if (profile.password && !profile.pemFile) {
    flags.push('-o', 'PreferredAuthentications=keyboard-interactive,password');
  }

  if (profile.pemFile) {
    // Expand leading ~ so manually-typed paths like ~/.ssh/id_rsa work correctly.
    const resolvedPem = String(profile.pemFile).replace(/^~(?=$|\/|\\)/, process.env.HOME || '~');
    flags.push('-i', resolvedPem);
    // IdentitiesOnly=yes forces SSH to ONLY use the specified key file —
    // skip ssh-agent lookup entirely. Prevents auth failures when the MCP
    // server process (spawned by Claude.app) has no SSH_AUTH_SOCK.
    flags.push('-o', 'IdentitiesOnly=yes');
  }

  if (profile.compression) flags.push('-C');
  if (profile.verbose)     flags.push('-v');
  if (profile.agentForwarding) flags.push('-A');
  if (profile.x11Forwarding)   flags.push('-X');
  if (profile.ipv4) flags.push('-4');
  if (profile.ipv6) flags.push('-6');

  if (profile.strictHostOff) {
    flags.push('-o', 'StrictHostKeyChecking=no');
    flags.push('-o', 'UserKnownHostsFile=/dev/null');
  }

  if (profile.keepAlive) {
    flags.push('-o', 'ServerAliveInterval=60');
  }

  if (profile.extraOptions) {
    const extra = profile.extraOptions.trim().split(/\s+/);
    flags.push(...extra);
  }

  return flags;
}

// ---------------------------------------------------------------------------
// Per-protocol command builders
// ---------------------------------------------------------------------------

function buildSSHCommand(profile) {
  const args = buildCommonSSHFlags(profile);

  if (profile.port && profile.port !== 22) {
    args.push('-p', String(profile.port));
  }

  // ProxyCommand — mutually exclusive; Cloudflare Access takes priority.
  // Only one ProxyCommand can be active (SSH ignores duplicates unpredictably).
  if (profile.cloudflareAccess) {
    args.push(...buildCloudflareProxyFlags(profile.cloudflaredPath || null));
  } else if (profile.proxyEnabled) {
    args.push(...buildJumpHostProxyCommand(profile));
  }

  // Port forwarding rules
  if (Array.isArray(profile.portForwards)) {
    for (const pf of profile.portForwards) {
      if (!pf.enabled) continue;
      if (pf.type === 'dynamic' && pf.localPort) {
        args.push('-D', String(pf.localPort));
      } else if (pf.type === 'local' && pf.localPort && pf.remoteHost && pf.remotePort) {
        args.push('-L', `${pf.localPort}:${pf.remoteHost}:${pf.remotePort}`);
      } else if (pf.type === 'remote' && pf.localPort && pf.remoteHost && pf.remotePort) {
        args.push('-R', `${pf.remotePort}:${pf.remoteHost}:${pf.localPort}`);
      }
    }
  }

  const userHost = profile.username
    ? `${profile.username}@${profile.host}`
    : profile.host;

  args.push(userHost);

  // Password injection strategy:
  //   • No port forwards → PTY auto-type (renderer watches for "Password:" prompt).
  //   • Port forwards present → use SSH_ASKPASS so auth completes immediately and
  //     the SOCKS / local / remote listeners bind without waiting for PTY input.
  //     Without this, -D/-L/-R ports are unavailable until the user interacts with
  //     the terminal, which defeats the purpose of background tunnels.
  const hasPortForwards = Array.isArray(profile.portForwards) &&
    profile.portForwards.some(pf => pf.enabled);
  if (hasPortForwards && profile.password && !profile.pemFile) {
    return wrapWithAskpass('ssh', args, profile);
  }
  return { command: 'ssh', args, env: {}, _cleanupFiles: [] };
}

function buildSFTPCommand(profile) {
  const args = buildCommonSSHFlags(profile);

  if (profile.port && profile.port !== 22) {
    args.push('-P', String(profile.port)); // SFTP uses -P (uppercase)
  }

  // ProxyCommand — same mutual-exclusion rule as SSH
  if (profile.cloudflareAccess) {
    args.push(...buildCloudflareProxyFlags(profile.cloudflaredPath || null));
  } else if (profile.proxyEnabled) {
    args.push(...buildJumpHostProxyCommand(profile));
  }

  const userHost = profile.username
    ? `${profile.username}@${profile.host}`
    : profile.host;

  args.push(userHost);

  return wrapWithSshpass('sftp', args, profile);
}

function buildSCPCommand(profile) {
  const args = buildCommonSSHFlags(profile);

  if (profile.port && profile.port !== 22) {
    args.push('-P', String(profile.port)); // SCP uses -P (uppercase)
  }

  // ProxyCommand — same mutual-exclusion rule as SSH
  if (profile.cloudflareAccess) {
    args.push(...buildCloudflareProxyFlags(profile.cloudflaredPath || null));
  } else if (profile.proxyEnabled) {
    args.push(...buildJumpHostProxyCommand(profile));
  }

  if (profile.scpLegacy)    args.push('-O');
  if (profile.scpRecursive) args.push('-r');

  const userHost = profile.username
    ? `${profile.username}@${profile.host}`
    : profile.host;

  const remotePath = profile.remotePath || '.';
  const localPath  = profile.localPath  || '.';

  if (profile.direction === 'download') {
    args.push(`${userHost}:${remotePath}`, localPath);
  } else {
    args.push(localPath, `${userHost}:${remotePath}`);
  }

  return wrapWithSshpass('scp', args, profile);
}

function buildTelnetCommand(profile) {
  const args = [profile.host];

  if (profile.port) {
    args.push(String(profile.port));
  }

  if (profile.telnetOptions) {
    const extraArgs = profile.telnetOptions.trim().split(/\s+/);
    args.unshift(...extraArgs);
  }

  return { command: 'telnet', args, env: {} };
}

function buildFTPCommand(profile) {
  const args = [];

  if (profile.port) {
    args.push('-P', String(profile.port));
  }

  if (profile.ftpOptions) {
    const extraArgs = profile.ftpOptions.trim().split(/\s+/);
    args.push(...extraArgs);
  }

  const userHost = profile.username
    ? `${profile.username}@${profile.host}`
    : profile.host;

  args.push(userHost);

  return { command: 'ftp', args, env: {} };
}

// ---------------------------------------------------------------------------
// SSH config import / export
// ---------------------------------------------------------------------------

/**
 * Parse an OpenSSH config file text into Prateek-Term profile objects.
 */
function parseSSHConfig(text) {
  const profiles = [];
  let current = null;

  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;

    const m = line.match(/^(\S+)\s+(.*)$/);
    if (!m) continue;
    const [, key, value] = m;
    const k = key.toLowerCase();

    if (k === 'host') {
      if (current && current.name !== '*') profiles.push(current);
      current = {
        id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
        name: value.trim(),
        protocol: 'ssh',
        host: '',
        port: null,
        username: '',
        tags: [],
        sshMode: 'terminal',
        authType: 'key',
        keyMode: 'file',
        pemFile: null,
        pemText: null,
        password: null,
        compression: false, verbose: false, agentForwarding: false,
        x11Forwarding: false, strictHostOff: false, keepAlive: false,
        ipv4: false, ipv6: false, extraOptions: '',
      };
    } else if (current) {
      if (k === 'hostname')     current.host     = value.trim();
      else if (k === 'port')    current.port     = parseInt(value, 10) || null;
      else if (k === 'user')    current.username = value.trim();
      else if (k === 'identityfile') {
        current.pemFile  = value.trim().replace(/^~/, process.env.HOME || '~');
        current.authType = 'key';
        current.keyMode  = 'file';
      }
      else if (k === 'compression')           current.compression     = /yes/i.test(value);
      else if (k === 'forwardagent')           current.agentForwarding = /yes/i.test(value);
      else if (k === 'forwardx11')             current.x11Forwarding   = /yes/i.test(value);
      else if (k === 'stricthostkeychecking')  current.strictHostOff   = /no/i.test(value);
      else if (k === 'serveralivecountmax' || k === 'serveraliveinterval') current.keepAlive = true;
    }
  }
  if (current && current.name !== '*') profiles.push(current);
  return profiles;
}

/**
 * For JSON export: key-file profiles carry the key's CONTENT instead of a path
 * that only exists on this computer, so the export imports anywhere (another
 * machine, the web client). Returns new objects; names of unreadable keys are
 * listed in `missing` and those profiles are left as they were.
 * @param {object[]} profiles
 * @param {{readFile: (p: string) => string, home: string}} io
 * @returns {{profiles: object[], missing: string[]}}
 */
function inlineKeyFiles(profiles, { readFile, home }) {
  const missing = [];
  const out = profiles.map((p) => {
    if (p.authType !== 'key' || !p.pemFile) return p;
    try {
      const pemText = readFile(String(p.pemFile).replace(/^~(?=$|\/|\\)/, home));
      return { ...p, keyMode: 'paste', pemFile: null, pemText };
    } catch {
      missing.push(p.name || p.host || '(unnamed)');
      return p;
    }
  });
  return { profiles: out, missing };
}

/**
 * For JSON export: an SSH profile with no username logs in as whoever runs ssh,
 * which on another computer (e.g. the web client's Pi, user "pi") is someone
 * else. Writing in this computer's login name keeps the profile meaning the same.
 * @param {object[]} profiles
 * @param {string} loginName  e.g. os.userInfo().username
 * @returns {object[]} new objects; the input is not changed
 */
function fillDefaultUser(profiles, loginName) {
  if (!loginName) return profiles;
  return profiles.map((p) => ((p.protocol || 'ssh') === 'ssh' && p.host && !p.username
    ? { ...p, username: loginName } : p));
}

/**
 * Convert Prateek-Term profiles → OpenSSH config text.
 */
function profilesToSSHConfig(profiles) {
  const sshProfiles = profiles.filter(p => p.protocol === 'ssh' && p.host);
  if (!sshProfiles.length) return '# No SSH profiles to export\n';

  const lines = [
    '# Prateek-Term SSH Config — compatible with Termius, Tabby, and any OpenSSH client',
    `# Generated: ${new Date().toISOString()}`,
    '',
  ];

  for (const p of sshProfiles) {
    lines.push(`Host ${p.name || p.host}`);
    lines.push(`    HostName ${p.host}`);
    if (p.port)     lines.push(`    Port ${p.port}`);
    if (p.username) lines.push(`    User ${p.username}`);
    if (p.pemFile)  lines.push(`    IdentityFile ${p.pemFile}`);
    if (p.compression)    lines.push('    Compression yes');
    if (p.agentForwarding) lines.push('    ForwardAgent yes');
    if (p.x11Forwarding)   lines.push('    ForwardX11 yes');
    if (p.strictHostOff) {
      lines.push('    StrictHostKeyChecking no');
      lines.push('    UserKnownHostsFile /dev/null');
    }
    if (p.keepAlive) {
      lines.push('    ServerAliveInterval 60');
      lines.push('    ServerAliveCountMax 3');
    }
    lines.push('');
  }

  return lines.join('\n');
}

// ---------------------------------------------------------------------------
// Chrome SOCKS5 proxy PAC builder
// ---------------------------------------------------------------------------

/**
 * Build a PAC data: URL that routes only the listed hosts through a local
 * SOCKS5 proxy, returning DIRECT for everything else.
 *
 * Supported entry formats (comma-separated in listStr):
 *   192.168.2.0/24   → isInNet CIDR check
 *   *.company.com    → shExpMatch wildcard
 *   10.0.0.5         → exact host== match
 */
function buildIncludePacUrl(socksPort, listStr) {
  const entries = listStr.split(',').map(s => s.trim()).filter(Boolean);
  const conditions = entries.map(entry => {
    const cidrMatch = entry.match(/^(\d+\.\d+\.\d+\.\d+)\/(\d+)$/);
    if (cidrMatch) {
      const bits = parseInt(cidrMatch[2], 10);
      const mask = Array.from({ length: 4 }, (_, i) =>
        Math.max(0, Math.min(255, 256 - Math.pow(2, Math.max(0, 8 - Math.max(0, bits - i * 8)))))
      ).join('.');
      return `isInNet(host,"${cidrMatch[1]}","${mask}")`;
    }
    if (entry.includes('*')) return `shExpMatch(host,"${entry}")`;
    return `host=="${entry}"`;
  });
  const guard = conditions.length
    ? `if(${conditions.join('||')})return"SOCKS5 127.0.0.1:${socksPort}";`
    : '';
  const pac = `function FindProxyForURL(url,host){${guard}return"DIRECT";}`;
  return `data:application/x-ns-proxy-autoconfig,${encodeURIComponent(pac)}`;
}

// ---------------------------------------------------------------------------
// Cloudflare Access — token preflight & error translation
// ---------------------------------------------------------------------------

// Decode a JWT's `exp` claim (epoch seconds), or null if unparseable.
function decodeJwtExp(jwt) {
  const parts = String(jwt).split('.');
  if (parts.length < 2) return null;
  try {
    const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
    return typeof payload.exp === 'number' ? payload.exp : null;
  } catch {
    return null;
  }
}

/**
 * Inspect the cached Cloudflare Access token for an SSH hostname. cloudflared
 * stores it at ~/.cloudflared/<hostname>-<hash>-token (a JWT). The connection's
 * ProxyCommand runs cloudflared non-interactively, so it can't log in on its
 * own — a valid token must already exist, or the SSH session dies at key
 * exchange. This lets the app check first and offer a login.
 *
 * @param {string} hostname
 * @param {string} [dir] token directory (defaults to ~/.cloudflared) — injectable for tests
 * @param {number} [nowSec] current epoch seconds (injectable for tests)
 * @returns {{status:'valid'|'expired'|'missing', expiresAt:(number|null)}}
 */
function cloudflareTokenStatus(hostname, dir, nowSec) {
  if (!hostname) return { status: 'missing', expiresAt: null };
  const base = dir || path.join(os.homedir(), '.cloudflared');
  let files;
  try { files = fs.readdirSync(base); } catch { return { status: 'missing', expiresAt: null }; }

  const prefix = `${hostname}-`;
  const match = files.find((f) => f.startsWith(prefix) && f.endsWith('-token'));
  if (!match) return { status: 'missing', expiresAt: null };

  let raw = '';
  try { raw = fs.readFileSync(path.join(base, match), 'utf8').trim(); } catch { /* unreadable */ }
  if (!raw) return { status: 'missing', expiresAt: null };

  const exp = decodeJwtExp(raw);
  if (exp == null) return { status: 'valid', expiresAt: null }; // present but opaque — let cloudflared decide
  const now = typeof nowSec === 'number' ? nowSec : Math.floor(Date.now() / 1000);
  return { status: exp > now ? 'valid' : 'expired', expiresAt: exp };
}

/**
 * Translate raw SSH/cloudflared failure output into an actionable hint for a
 * Cloudflare Access connection, or null if nothing is recognised. Order matters:
 * most-specific signatures first.
 */
function cloudflareErrorHint(text) {
  const s = String(text || '');
  if (/certificate signed by unknown authority|failed to verify certificate|\bx509:/i.test(s)) {
    return 'A TLS-inspecting firewall (e.g. FortiGate) is intercepting this host. Exempt the domain from SSL deep-inspection, or connect from a network/VPN without interception.';
  }
  if (/unable to find config file/i.test(s)) {
    return 'cloudflared ran without its subcommand — update Prateek-Term (the ProxyCommand quoting was fixed).';
  }
  if (/kex_exchange_identification|Connection closed by/i.test(s)) {
    return 'Cloudflare Access login required, or the tunnel origin is unreachable. Log in to Cloudflare Access and reconnect; if it still closes, the device tunnel/SSH service may be down.';
  }
  return null;
}

/**
 * The passwords a connection will be asked for, in the order ssh asks.
 *
 * A jump-host connection produces TWO prompts — the jump host's, then the
 * target's — and ssh labels each one "user@host's password:". Holding a single
 * password and answering the first /password/i match sends the TARGET secret to
 * the JUMP host, then leaves nothing for the target. Each entry therefore
 * carries the user@host it belongs to.
 *
 * Mirrored in the renderer (buildPasswordQueue in app.js) because renderer code
 * cannot require main-process modules; tests keep the two in step.
 */
function buildPasswordQueue(profile) {
  if (!profile || (profile.protocol && profile.protocol !== 'ssh')) return [];
  const who = (user, host) => (user ? `${user}@${host}` : String(host || ''));
  const q = [];
  if (profile.proxyEnabled && profile.proxyPassword && profile.proxyHost) {
    q.push({ who: who(profile.proxyUsername, profile.proxyHost), password: profile.proxyPassword, kind: 'proxy' });
  }
  // authType may be MISSING on profiles written before the auth-button fix
   // (an undefined state.authType was omitted by JSON.stringify). A stored
   // password is itself proof of password auth, so do not ignore it.
  const targetIsPassword = profile.authType === 'password'
    || (profile.authType === undefined && !!profile.password);
  if (targetIsPassword && profile.password && profile.host) {
    q.push({ who: who(profile.username, profile.host), password: profile.password, kind: 'target' });
  }
  return q;
}

/**
 * Fill in the passwords a renderer does not hold from the stored profile, so a
 * browser never has to receive a saved secret. A password typed into the form
 * for this connection wins; the stored one fills any gap. Neither argument is
 * modified.
 */
function withStoredSecrets(passed, stored) {
  if (!passed) return null;
  if (!stored) return { ...passed };
  // The id and the profile both come from the renderer — a browser, in the web
  // client. Only fill a secret in for the exact host, port and user it was saved
  // for, or a real id pointed at another host would hand that host the password.
  const port = (p) => Number(p || 22);
  const sameTarget = passed.host === stored.host && (passed.username || '') === (stored.username || '')
    && port(passed.port) === port(stored.port);
  const sameJump = passed.proxyHost === stored.proxyHost && (passed.proxyUsername || '') === (stored.proxyUsername || '')
    && port(passed.proxyPort) === port(stored.proxyPort);
  return {
    ...passed,
    password: passed.password || (sameTarget ? stored.password : undefined),
    proxyPassword: passed.proxyPassword || (sameJump ? stored.proxyPassword : undefined),
  };
}

/**
 * Pick the queued password that answers this prompt, removing it from the queue.
 * Returns null when nothing matches — on a multi-hop connection that is
 * deliberate: guessing is what sent the wrong secret to the wrong host.
 */
function answerPasswordPrompt(queue, buffer) {
  if (!Array.isArray(queue) || !queue.length) return null;
  if (!/password/i.test(String(buffer || ''))) return null;
  let i = queue.findIndex((e) => e.who && String(buffer).includes(e.who));
  // Single unambiguous hop: some servers just say "Password:" with no user@host.
  // Never applies to a jump hop — on macOS/Linux sshpass answers that one inside
  // the ProxyCommand's own PTY, so an unmatched proxy entry means "already done",
  // not "this prompt is probably it". Guessing there would type the jump host's
  // password into whatever asked, including an already-logged-in target shell.
  // Only for a bare "Password:" line, though: "[sudo] password for root:" or
  // "Current password:" after login must never get the SSH password.
  if (i === -1 && queue.length === 1 && queue[0].kind !== 'proxy'
    && /(?:^|[\r\n])\s*password:\s*$/i.test(String(buffer))) i = 0;
  if (i === -1) return null;
  // ssh authenticates hop by hop in queue order, so a prompt from hop i proves
  // every earlier hop is already through — answered out-of-band by sshpass and
  // never going to prompt us. Drop them with it: a hop left queued forever
  // blocks the OSC 7 cwd reporter (see maybeFireOscInjection) and leaves a live
  // password waiting to be typed at the next line of output saying "password".
  return queue.splice(0, i + 1)[i].password;
}

/**
 * Translate a raw SSH failure into something the user can act on.
 * Returns null when the text is not a case we recognise.
 */
function sshErrorHint(text) {
  const s = String(text || '');
  // ssh could not exec its ProxyCommand. On Windows this was our own bug (the
  // jump-host command named `sshpass`, which has no Windows port), but a
  // hand-written ProxyCommand can do it too.
  if (/CreateProcessW failed|posix_spawnp|exec request failed/i.test(s)) {
    return 'The jump-host command could not be started — a program it needs is missing. '
         + 'On Windows there is no sshpass, so a jump host cannot use a saved password: '
         + 'set the jump host to Key File auth, or update Prateek-Term.';
  }
  if (/timed out during banner exchange|Connection timed out during banner/i.test(s)) {
    return 'The jump host connected but relayed nothing. Usually a wedged ssh-agent '
         + '(SSH_AUTH_SOCK set with no live agent) or an unreachable target behind the jump.';
  }
  if (/Permission denied \(publickey/i.test(s)) {
    return 'The server rejected your key. Check the profile\'s key file, or switch to password auth.';
  }
  return null;
}

module.exports = {
  writeAskpassScript,
  cloudflareTokenStatus,
  cloudflareErrorHint,
  sshErrorHint,
  buildPasswordQueue,
  answerPasswordPrompt,
  withStoredSecrets,
  decodeJwtExp,
  wrapWithAskpass,
  findSshpass,
  isSshpassAvailable,
  wrapWithSshpass,
  buildCommonSSHFlags,
  buildSSHCommand,
  buildSFTPCommand,
  buildSCPCommand,
  buildTelnetCommand,
  buildFTPCommand,
  parseSSHConfig,
  profilesToSSHConfig,
  inlineKeyFiles,
  fillDefaultUser,
  findCloudflared,
  buildCloudflareProxyFlags,
  buildJumpHostProxyCommand,
  buildIncludePacUrl,
};
