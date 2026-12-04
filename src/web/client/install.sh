#!/usr/bin/env bash
# install.sh - install prateek-term-mcp (the Prateek-Term server's devices as MCP tools) for Claude Code.
#
# Run it from the folder you downloaded the release into (prateek-term-mcp.js, install.sh, SHA256SUMS):
#   bash ./install.sh
#
# It verifies the checksums, checks the prerequisites (Claude Code, Node 18+, cloudflared) and offers to
# install missing ones with Homebrew on macOS, copies the client to ~/.local/share/prateek-term-mcp/<version>/
# (so each version stays pinned and the download folder can go), registers it with Claude Code as
# `prateek-term-pi` (user scope, replacing an older registration), and offers to do the first Cloudflare
# sign-in now. Re-run with a newer release to upgrade.
#
# Sign-in: people use their own Cloudflare Access login (a browser opens once; cloudflared keeps the token).
# Headless runners instead export CF_ACCESS_CLIENT_ID / CF_ACCESS_CLIENT_SECRET (an Access service token
# the server owner has linked to a person) in the environment Claude Code runs in; nothing secret is
# written by this script.
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
NAME="prateek-term-pi"
URL="${PRATEEK_TERM_MCP_URL:-https://mcp.prateek.uk}"
say()  { printf '\033[1m%s\033[0m\n' "$*"; }
warn() { printf '\033[33m%s\033[0m\n' "$*" >&2; }
die()  { printf '\033[31m%s\033[0m\n' "$*" >&2; exit 1; }

[ -f "$HERE/prateek-term-mcp.js" ] || die "prateek-term-mcp.js not found next to install.sh - run this from the release folder."
version=$(sed -n "s/^const VERSION = '\(.*\)';/\1/p" "$HERE/prateek-term-mcp.js")
[ -n "$version" ] || die "can't read VERSION from prateek-term-mcp.js"
say "prateek-term-mcp $version  ->  $URL"

if [ -f "$HERE/SHA256SUMS" ]; then
    if command -v shasum >/dev/null; then sum="shasum -a 256"; else sum="sha256sum"; fi
    (cd "$HERE" && grep -E ' (prateek-term-mcp\.js|install\.sh)$' SHA256SUMS | $sum -c -) \
        || die "checksum mismatch - re-download the release."
else
    warn "no SHA256SUMS next to the files - skipping the integrity check"
fi

# --- prerequisites ---------------------------------------------------------------------------------
os=$(uname -s)
missing=()
offer_brew() {   # offer_brew <formula> <why>
    if [ "$os" = Darwin ] && command -v brew >/dev/null; then
        read -r -p "  $1 is missing ($2). Install it with 'brew install $1'? [Y/n] " a
        case "${a:-y}" in y|Y|yes) brew install "$1"; return 0 ;; esac
    fi
    return 1
}
need() {         # need <command> <formula> <why> <manual-install-hint>
    command -v "$1" >/dev/null && return 0
    offer_brew "$2" "$3" && command -v "$1" >/dev/null && return 0
    missing+=("$1 ($3): $4")
}
need claude      ""          "Claude Code itself"            "https://claude.com/claude-code"
need node        node        "runs the MCP client"           "https://nodejs.org (version 18 or newer)"
need cloudflared cloudflared "the Cloudflare sign-in helper" "https://pkg.cloudflare.com/index.html (Linux) / brew install cloudflared (macOS)"
if [ ${#missing[@]} -gt 0 ]; then
    warn "Missing prerequisites:"
    for m in "${missing[@]}"; do warn "  - $m"; done
    die "Install those, then run install.sh again."
fi
node_major=$(node -p 'process.versions.node.split(".")[0]')
[ "$node_major" -ge 18 ] || die "Node $(node -v) is too old: prateek-term-mcp needs Node 18 or newer."
say "prerequisites: claude, node $(node -v), cloudflared ($(cloudflared --version 2>&1 | awk '{print $3; exit}')) - ok"

# --- install + register -----------------------------------------------------------------------------
dest="$HOME/.local/share/prateek-term-mcp/$version"
install -d "$dest"
install -m 755 "$HERE/prateek-term-mcp.js" "$dest/prateek-term-mcp.js"
node_bin=$(command -v node)
say "installed to $dest"

claude mcp remove --scope user "$NAME" >/dev/null 2>&1 || true
if [ "$URL" = "https://mcp.prateek.uk" ]; then
    claude mcp add --scope user "$NAME" -- "$node_bin" "$dest/prateek-term-mcp.js"
else
    claude mcp add --scope user "$NAME" -e "PRATEEK_TERM_MCP_URL=$URL" -- "$node_bin" "$dest/prateek-term-mcp.js"
fi
say "registered with Claude Code as '$NAME' (user scope)"

# --- first sign-in (optional; the first tool call would do it otherwise) ------------------------------
if [ -z "${CF_ACCESS_CLIENT_ID:-}" ] && [ -t 0 ]; then
    if cloudflared access token -app="$URL" >/dev/null 2>&1; then
        say "already signed in to $URL"
    else
        read -r -p "Sign in to $URL now? A browser tab opens for the Cloudflare sign-in. [Y/n] " a
        case "${a:-y}" in y|Y|yes) cloudflared access login "$URL" || warn "sign-in did not finish - the first tool call will ask again" ;; esac
    fi
fi
echo
echo "Next: start a NEW Claude Code session and ask it to \"run roll_call\"."
echo "If it says you have no access, ask the server's owner to add your email to the mcp access policy."
