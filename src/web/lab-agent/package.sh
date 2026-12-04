#!/usr/bin/env bash
# package.sh - build the lab agent package the hub serves to lab machines.
#   bash src/web/lab-agent/package.sh <outdir>      (on the Pi: package.sh "$DATA_DIR/lab-agent")
# Writes <outdir>/agent.tgz (the agent's require-closure, the unit, a minimal package.json and
# install.sh, so an installed lab can upgrade with sudo bash /opt/prateek-lab/install.sh --upgrade)
# and <outdir>/install.sh (a copy, served for the first install). The file list is computed by tracing require() calls from
# src/web/lab-agent.js, so it cannot drift from the code; a missing source file fails the build.
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/../../.." && pwd)"
[ $# -eq 1 ] && [ -n "$1" ] || { echo "usage: package.sh <outdir>" >&2; exit 2; }
command -v node >/dev/null || { echo "package.sh: node is required" >&2; exit 1; }
mkdir -p "$1"
out="$(cd "$1" && pwd)"
stage="$(mktemp -d)"
list="$(mktemp)"
trap 'rm -rf "$stage" "$list"' EXIT

# Trace relative require()s from the entry. server.js loads the hub (and its Cloudflare Access
# check) only inside main(), which the agent never runs, so those two are not followed.
ROOT="$ROOT" node - "$stage" <<'NODE'
const fs = require('fs'), path = require('path');
const root = process.env.ROOT, stage = process.argv[2];
const SKIP = new Set(['src/web/server.js -> ./hub', 'src/web/server.js -> ./access-auth']);
const seen = new Set();
function visit(rel) {
  if (seen.has(rel)) return;
  const abs = path.join(root, rel);
  if (!fs.existsSync(abs)) { console.error('package.sh: missing source file ' + rel); process.exit(1); }
  seen.add(rel);
  if (!rel.endsWith('.js')) return;
  const src = fs.readFileSync(abs, 'utf8');
  for (const m of src.matchAll(/require\(\s*(['"])(\.[^'"]*)\1\s*\)/g)) {
    if (SKIP.has(rel + ' -> ' + m[2])) continue;
    let target = path.posix.normalize(path.posix.join(path.posix.dirname(rel), m[2]));
    if (!fs.existsSync(path.join(root, target)) && fs.existsSync(path.join(root, target + '.js'))) target += '.js';
    visit(target);
  }
}
visit('src/web/lab-agent.js');
const web = JSON.parse(fs.readFileSync(path.join(root, 'src/web/package.json'), 'utf8'));
// Exact versions, from the repo's resolved lockfile (no network, nothing floating on the lab machine).
const lock = JSON.parse(fs.readFileSync(path.join(root, 'package-lock.json'), 'utf8'));
const dep = (n) => {
  const v = lock.packages && lock.packages['node_modules/' + n] && lock.packages['node_modules/' + n].version;
  if (!v) { console.error('package.sh: ' + n + ' not found in package-lock.json'); process.exit(1); }
  return v;
};
const pkg = {
  name: 'prateek-lab-agent', private: true, version: web.version,
  description: 'Prateek-Term lab agent: dials out to the hub and serves this lab.',
  main: 'src/web/lab-agent.js',
  dependencies: { 'node-pty': dep('node-pty'), ws: dep('ws') },
  optionalDependencies: { serialport: dep('serialport') }, // the agent runs without serial if it will not install
};
const copy = (from, to) => { fs.mkdirSync(path.dirname(path.join(stage, to)), { recursive: true }); fs.copyFileSync(from, path.join(stage, to)); };
for (const rel of seen) if (rel !== 'src/web/package.json') copy(path.join(root, rel), rel);
// lab-agent.js reads its version from src/web/package.json; ship the minimal one in both places.
for (const rel of ['package.json', 'src/web/package.json']) {
  fs.mkdirSync(path.dirname(path.join(stage, rel)), { recursive: true });
  fs.writeFileSync(path.join(stage, rel), JSON.stringify(pkg, null, 2) + '\n');
}
copy(path.join(root, 'src/web/lab-agent/prateek-lab.service'), 'prateek-lab.service');
NODE

[ -f "$HERE/install.sh" ] || { echo "package.sh: install.sh missing" >&2; exit 1; }
cp "$HERE/install.sh" "$stage/install.sh"
chmod 644 "$stage/install.sh"
(cd "$stage" && find . -type f | sed 's|^\./||' | LC_ALL=C sort > "$list")
# COPYFILE_DISABLE: no macOS ._ files in the tarball.
(cd "$stage" && COPYFILE_DISABLE=1 tar -czf "$out/agent.tgz" -T "$list")
cp "$HERE/install.sh" "$out/install.sh"
chmod 755 "$out/install.sh"
echo "$out/agent.tgz"
tar -tzf "$out/agent.tgz"
