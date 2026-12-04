#!/usr/bin/env bash
# package.sh - build the prateek-term-mcp release folder: the client, install.sh and SHA256SUMS.
#   bash src/web/client/package.sh            -> dist/prateek-term-mcp-<version>/
# Attach the three files to a release; users download them and run install.sh.
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/../../.." && pwd)"
version=$(sed -n "s/^const VERSION = '\(.*\)';/\1/p" "$HERE/prateek-term-mcp.js")
[ -n "$version" ] || { echo "can't read VERSION from prateek-term-mcp.js" >&2; exit 1; }
out="$ROOT/dist/prateek-term-mcp-$version"
rm -rf "$out" && mkdir -p "$out"
cp "$HERE/prateek-term-mcp.js" "$HERE/install.sh" "$out/"
chmod 755 "$out/prateek-term-mcp.js" "$out/install.sh"
if command -v shasum >/dev/null; then sum="shasum -a 256"; else sum="sha256sum"; fi
(cd "$out" && $sum prateek-term-mcp.js install.sh > SHA256SUMS)
echo "$out"
ls -l "$out"
