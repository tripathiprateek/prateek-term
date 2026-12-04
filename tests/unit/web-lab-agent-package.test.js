'use strict';
/**
 * The lab agent package: package.sh builds agent.tgz + install.sh; the tarball must
 * hold the agent's whole require-closure and nothing secret; install.sh must be sane.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync, spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '../..');
const DIR = path.join(ROOT, 'src/web/lab-agent');
const PACKAGE_SH = path.join(DIR, 'package.sh');
const INSTALL_SH = path.join(DIR, 'install.sh');

// The lab agent, package.sh and install.sh target Linux labs only, and this file drives bash, tar and find on them:
// on Windows (Git Bash path and ownership semantics differ) the whole file is skipped.
const ON_WINDOWS = process.platform === 'win32';
if (ON_WINDOWS) { global.describe = describe.skip; global.test = test.skip; }

let tmp, outDir, files, unpacked;
beforeAll(() => {
  if (ON_WINDOWS) return;
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lab-agent-pkg-'));
  outDir = path.join(tmp, 'out');
  execFileSync('bash', [PACKAGE_SH, outDir], { cwd: ROOT, stdio: 'pipe' });
  files = execFileSync('tar', ['-tzf', path.join(outDir, 'agent.tgz')], { encoding: 'utf8' })
    .split('\n').filter(Boolean).map((f) => f.replace(/^\.\//, '')).filter((f) => !f.endsWith('/'));
  unpacked = path.join(tmp, 'unpacked');
  fs.mkdirSync(unpacked);
  execFileSync('tar', ['-xzf', path.join(outDir, 'agent.tgz'), '-C', unpacked]);
});
afterAll(() => { if (tmp) fs.rmSync(tmp, { recursive: true, force: true }); });

describe('package.sh output', () => {
  test('writes agent.tgz and a byte-identical install.sh copy', () => {
    expect(fs.statSync(path.join(outDir, 'agent.tgz')).size).toBeGreaterThan(1000);
    expect(fs.readFileSync(path.join(outDir, 'install.sh'), 'utf8')).toBe(fs.readFileSync(INSTALL_SH, 'utf8'));
  });

  test('holds the agent files, their src/main dependencies, the unit and a package.json', () => {
    const want = [
      'src/web/lab-agent.js', 'src/web/lab-link.js', 'src/web/rpc.js', 'src/web/agent.js', 'src/web/reservations.js',
      'src/web/serial.js', 'src/web/user-store.js', 'src/web/server.js', 'src/web/member-handlers.js', 'src/web/package.json',
      'src/main/session-manager.js', 'src/main/platform.js', 'src/main/ssh-utils.js', 'src/main/agent-buffers.js',
      'package.json', 'prateek-lab.service', 'install.sh',
    ];
    for (const f of want) expect(files).toContain(f);
  });

  test('ships install.sh in the tarball, byte-identical, so an installed lab can run it with --upgrade', () => {
    expect(fs.readFileSync(path.join(unpacked, 'install.sh'), 'utf8')).toBe(fs.readFileSync(INSTALL_SH, 'utf8'));
    expect(fs.readFileSync(INSTALL_SH, 'utf8')).toContain('sudo bash /opt/prateek-lab/install.sh --upgrade');
  });

  test('holds nothing secret, nothing of the hub, no tests or node_modules', () => {
    // matched on the whole path: no .env, members.json, labs.json, anything with "key", no node_modules/tests
    const bad = files.filter((f) => /\.env|members\.json|labs\.json|key|(^|\/)(node_modules|tests?)(\/|$)/i.test(f));
    expect(bad).toEqual([]);
    for (const hubOnly of ['src/web/hub.js', 'src/web/access-auth.js', 'src/web/mcp-http.js', 'src/web/lab-endpoint.js', 'src/web/public']) {
      expect(files.filter((f) => f === hubOnly || f.startsWith(hubOnly + '/'))).toEqual([]);
    }
  });

  test('the listing is deterministic (sorted, identical on a second build)', () => {
    expect(files).toEqual([...files].sort());
    const out2 = path.join(tmp, 'out2');
    execFileSync('bash', [PACKAGE_SH, out2], { cwd: ROOT, stdio: 'pipe' });
    const again = execFileSync('tar', ['-tzf', path.join(out2, 'agent.tgz')], { encoding: 'utf8' }).split('\n').filter(Boolean).map((f) => f.replace(/^\.\//, ''));
    expect(again.filter((f) => !f.endsWith('/'))).toEqual(files);
  });

  test('package.json lists only ws, node-pty (and serialport as optional), pinned exactly from package-lock.json', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(unpacked, 'package.json'), 'utf8'));
    const web = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/web/package.json'), 'utf8'));
    const lock = JSON.parse(fs.readFileSync(path.join(ROOT, 'package-lock.json'), 'utf8')).packages;
    expect(Object.keys(pkg.dependencies).sort()).toEqual(['node-pty', 'ws']);
    expect(Object.keys(pkg.optionalDependencies)).toEqual(['serialport']);
    for (const n of ['ws', 'node-pty']) expect(pkg.dependencies[n]).toBe(lock['node_modules/' + n].version);
    expect(pkg.optionalDependencies.serialport).toBe(lock['node_modules/serialport'].version);
    for (const v of [...Object.values(pkg.dependencies), ...Object.values(pkg.optionalDependencies)]) expect(v).toMatch(/^\d+\.\d+\.\d+$/);
    expect(JSON.parse(fs.readFileSync(path.join(unpacked, 'src/web/package.json'), 'utf8')).version).toBe(web.version);
  });

  test('every bare require in the unpacked tree is a Node builtin or a declared dependency', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(unpacked, 'package.json'), 'utf8'));
    const declared = new Set([...Object.keys(pkg.dependencies), ...Object.keys(pkg.optionalDependencies)]);
    const bare = new Set();
    for (const f of files.filter((x) => x.endsWith('.js'))) {
      const src = fs.readFileSync(path.join(unpacked, f), 'utf8');
      for (const m of src.matchAll(/require\(\s*(['"])([^'"]+)\1\s*\)/g)) if (!m[2].startsWith('.')) bare.add(m[2]);
    }
    const bad = [...bare].filter((n) => !require('module').builtinModules.includes(n.replace(/^node:/, '')) && !declared.has(n.split('/')[0]));
    expect(bad).toEqual([]);
  });

  test('package.sh fails loudly without an output dir', () => {
    const r = spawnSync('bash', [PACKAGE_SH], { cwd: ROOT, encoding: 'utf8' });
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/usage/i);
  });
});

describe('the unpacked tarball is a complete closure', () => {
  test('every module the agent loads (lazy ones too) resolves from the unpacked tree', () => {
    const script = `
      const p = (f) => require(${JSON.stringify(unpacked)} + '/' + f);
      for (const f of ['src/web/lab-agent.js', 'src/web/server.js', 'src/main/session-manager.js', 'src/web/user-store.js',
        'src/web/rpc.js', 'src/web/agent.js', 'src/web/reservations.js', 'src/web/serial.js', 'src/main/platform.js']) p(f);
      const a = p('src/web/lab-agent.js');
      if (typeof a.runLabAgent !== 'function') throw new Error('runLabAgent missing');
      console.log('ok');`;
    const r = spawnSync(process.execPath, ['-e', script], {
      cwd: unpacked, encoding: 'utf8', env: { ...process.env, NODE_PATH: path.join(ROOT, 'node_modules') },
    });
    expect(r.stderr).toBe('');
    expect(r.stdout.trim()).toBe('ok');
  });

  test('the agent entry exits 2 without LAB_KEY', () => {
    const r = spawnSync(process.execPath, [path.join(unpacked, 'src/web/lab-agent.js')], {
      cwd: unpacked, encoding: 'utf8', env: { PATH: process.env.PATH, NODE_PATH: path.join(ROOT, 'node_modules') },
    });
    expect(r.status).toBe(2);
  });
});

describe('install.sh and the unit', () => {
  const sh = () => fs.readFileSync(INSTALL_SH, 'utf8');

  test('passes bash -n', () => {
    expect(spawnSync('bash', ['-n', INSTALL_SH], { encoding: 'utf8' }).status).toBe(0);
    expect(spawnSync('bash', ['-n', PACKAGE_SH], { encoding: 'utf8' }).status).toBe(0);
  });

  test('never echoes or prints the key', () => {
    const offenders = sh().split('\n').filter((l) => /\b(echo|printf)\b/.test(l) && /LAB_KEY|\$\{?key\b/.test(l));
    expect(offenders).toEqual([]);
  });

  test('strict mode, the flags, and the only place the key lands is lab.env (via key.conf)', () => {
    const s = sh();
    expect(s).toMatch(/set -euo pipefail/);
    expect(s).toMatch(/--upgrade/);
    expect(s).toMatch(/--allow-local-shell/);
    expect(s).toMatch(/KEY_CONF=\$DROPIN_DIR\/key\.conf/);
    expect(s).toMatch(/KEY_ENV=\/etc\/prateek-lab\/lab\.env/);
    expect(s).toMatch(/Authorization: Bearer/);
    expect(s).not.toMatch(/curl[^\n]*Bearer \$/); // the header goes through a 0600 curl config, not argv
  });

  test('install flow: restart not start, https only, build as the service user, rollback, exact documented command', () => {
    const s = sh();
    expect(s).toMatch(/systemctl restart "\$SVC"/);
    expect(s).not.toMatch(/systemctl start/);
    expect(s).toMatch(/"\$runuser_bin" -u "\$SVC"/);
    expect(s).toMatch(/mktemp -d \/opt\/\.prateek-lab\./);
    expect(s).toMatch(/rolled back/);
    expect(s).toMatch(/HUB_CONF/);
    expect(s).toContain("--proto '=https' --proto-redir '=https'");
    expect(s).not.toMatch(/ws:\/\/\*\)/); // plain ws/http hubs are rejected
    expect(s).toContain('install.sh | sudo bash');
    expect(s).not.toMatch(/^#.*LAB_KEY=<key>[^\n]*--preserve-env=LAB_KEY/m); // sudo logs what it preserves
    expect(s).toMatch(/sudo >= 1\.8\.21/);
    for (const l of s.split('\n').filter((x) => /^\s*curl .*-K/.test(x) || /curl -fsS /.test(x))) expect(l).toContain('--proto');
  });

  test('root never reads the unit or anything else from the service-user-owned tree after the handover', () => {
    const s = sh();
    expect(s).toMatch(/tar -xzOf "\$work\/agent\.tgz" prateek-lab\.service > "\$work\/unit\.tmpl"/);
    expect(s.indexOf('unit.tmpl')).toBeLessThan(s.indexOf('chown -R "$SVC" "$stage"'));
    expect(s).toMatch(/"\$work\/unit\.tmpl" > "\/etc\/systemd\/system/);
    expect(s).not.toMatch(/"\$(APP|stage)\/prateek-lab\.service" >/); // no sed/cp from the tree to /etc
    const afterChown = s.slice(s.indexOf('chown -R "$SVC" "$stage"'), s.indexOf('fresh_parent=$(mktemp'));
    expect(afterChown).not.toMatch(/\bsed\b|\bcp\b|\bsource\b|\. "/);
    expect(afterChown).not.toMatch(/\( cd "\$stage"/); // root never cd's into the tree; the cd happens inside the dropped-privilege sh
    expect(s).toMatch(/runuser_bin=\$\(command -v runuser\)/);
    expect(s).toMatch(/"\$runuser_bin" -u "\$SVC" -- env -i[\s\S]*sh -c 'cd "\$1" && exec npm install/);
  });

  test('the built tree is copied into fresh root-made inodes and only that is swapped in', () => {
    const s = sh();
    expect(s).toMatch(/fresh_parent=\$\(mktemp -d \/opt\/\.prateek-lab\.fresh\./);
    expect(s).toContain('fresh="$fresh_parent/app"');
    expect(s).toMatch(/rm -rf "\$fresh_parent"/);
    expect(s).toContain('find "$stage" ! -user "$SVC" -print -quit');
    expect(s.indexOf('find "$stage" ! -user "$SVC"')).toBeLessThan(s.indexOf('tar -C "$stage" -cf -'));
    expect(s).not.toMatch(/-links/);
    expect(s).toMatch(/tar -C "\$stage" -cf - \. \| tar -C "\$fresh" -xof -/);
    expect(s).toMatch(/mv "\$fresh" "\$APP"/);
    expect(s).not.toMatch(/mv "\$stage" "\$APP"/);
    expect(s.indexOf('pkill -KILL')).toBeLessThan(s.indexOf('fresh_parent=$(mktemp'));
    expect(s.indexOf('fresh_parent=$(mktemp')).toBeLessThan(s.indexOf('leftover=$(find "$fresh"'));
  });

  test('the ownership check ignores symlinks, and reports a world-writable file (static guard + real run)', () => {
    const line = sh().split('\n').find((l) => l.startsWith('leftover=$(find "$fresh"'));
    expect(line).toBeDefined();
    expect(line.indexOf('! -type l')).toBeGreaterThan(-1);
    expect(line.indexOf('! -type l')).toBeLessThan(line.indexOf('-perm -0002'));
    // run the exact expression; as a non-root test user, "! -user root" is swapped for "! -user <me>"
    const dir = fs.mkdtempSync(path.join(tmp, 'own-'));
    fs.writeFileSync(path.join(dir, 'good.js'), 'x'); fs.chmodSync(path.join(dir, 'good.js'), 0o644);
    fs.writeFileSync(path.join(dir, 'bad.js'), 'x'); fs.chmodSync(path.join(dir, 'bad.js'), 0o666);
    fs.mkdirSync(path.join(dir, '.bin')); fs.symlinkSync('../good.js', path.join(dir, '.bin', 'link'));
    const me = os.userInfo().username;
    const cmd = line.replace('! -user root', `! -user ${me}`).replace('leftover=$(', 'find_all() { ').replace(/ -print -quit\)$/, ' -print; }; find_all');
    const cmdOs = process.platform === 'darwin' ? cmd.replace('-perm /6000', '-perm +6000') : cmd; // BSD find spells it +mode
    const r = spawnSync('bash', ['-c', cmdOs], { encoding: 'utf8', env: { ...process.env, fresh: dir } });
    expect(r.stderr).toBe('');
    expect(r.stdout.trim().split('\n')).toEqual([path.join(dir, 'bad.js')]);
  });

  test('the service is stopped before staging, stragglers killed, ownership verified, rollback restarts', () => {
    const s = sh();
    expect(s.indexOf('systemctl stop "$SVC"')).toBeGreaterThan(-1);
    expect(s.indexOf('systemctl stop "$SVC"')).toBeLessThan(s.indexOf('mktemp -d /opt/'));
    expect(s).toMatch(/pkill -KILL -u "\$SVC"/);
    expect(s.indexOf('pkill -KILL')).toBeLessThan(s.indexOf('chown -R root:root "$fresh"'));
    expect(s).toContain('find "$fresh" \\( ! -user root');
    expect(s).toMatch(/systemctl is-active --quiet "\$SVC"/);
    expect(s.indexOf('systemctl is-active --quiet')).toBeLessThan(s.indexOf('systemctl stop "$SVC"'));
    expect(s).toMatch(/if \[ -f "\/etc\/systemd\/system\/\$SVC\.service" \]/);
    expect(s).toMatch(/was_stopped/);
    expect(s).toMatch(/rm -rf "\$old_path"/);
    expect(s).toMatch(/install -d -m 0755 \/opt/);
    for (const v of ['http_proxy', 'https_proxy', 'no_proxy', 'HTTPS_PROXY']) expect(s).toContain(v);
    expect(s).toContain("curl -fsSL --proto '=https' -H");
  });

  test('the unit carries the required hardening and identity', () => {
    const u = fs.readFileSync(path.join(DIR, 'prateek-lab.service'), 'utf8');
    for (const line of ['User=prateek-lab', 'Environment=DATA_DIR=/var/lib/prateek-lab', 'StateDirectory=prateek-lab',
      'Restart=always', 'RestartSec=5', 'NoNewPrivileges=yes', 'ProtectSystem=strict', 'ReadWritePaths=/var/lib/prateek-lab', 'PrivateTmp=yes']) {
      expect(u).toContain(line);
    }
    expect(u).not.toMatch(/LAB_KEY/);
    expect(u).toContain('Environment=SHELL=@SHELL@');
    expect(u).toContain('Type=exec');
    expect(u.split('\n').filter((l) => l.startsWith('#') && /@(NODE|SHELL)@/.test(l))).toEqual([]); // sed must not touch comments // else $SHELL is the nologin passwd shell
    expect(u).not.toMatch(/SupplementaryGroups/);
  });

  test('shellcheck is clean on both scripts (skipped when not installed)', () => {
    const has = spawnSync('shellcheck', ['--version'], { encoding: 'utf8' });
    if (has.error) return;
    const r = spawnSync('shellcheck', [INSTALL_SH, PACKAGE_SH], { encoding: 'utf8' });
    expect(r.stdout).toBe('');
    expect(r.status).toBe(0);
  });
});

describe('the lab key stays out of sudo logs and systemd\'s public view', () => {
  const s = fs.readFileSync(path.join(DIR, 'install.sh'), 'utf8');
  test('the hub fills the key slot; an unfilled slot counts as no key', () => {
    expect(s).toContain("hub_key='@HUB_LAB_KEY@'");
    expect(s).toMatch(/case "\$hub_key" in @\*@\) hub_key="" ;; esac/);
    expect(s).toMatch(/key="\$\{LAB_KEY:-\$hub_key\}"/);
  });
  test('the key is written only to a root 0600 EnvironmentFile, never as Environment=LAB_KEY', () => {
    expect(s).toContain('KEY_ENV=/etc/prateek-lab/lab.env');
    expect(s).toMatch(/printf '\[Service\]\\nEnvironmentFile=%s\\n' "\$KEY_ENV" > "\$KEY_CONF"/);
    expect(s).not.toMatch(/^Environment=LAB_KEY=/m); // systemctl show prints Environment= to any local user
    expect(s).toMatch(/chmod 600 "\$KEY_ENV\.new"/);
  });
});

