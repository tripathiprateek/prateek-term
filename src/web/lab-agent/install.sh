#!/usr/bin/env bash
# install.sh - install (or upgrade) the Prateek-Term lab agent on this machine. Run it as root via sudo:
#   curl -fsSL --proto '=https' -H "Authorization: Bearer <key>" https://labs.prateek.uk/install.sh | sudo bash
#   ... | sudo bash -s -- --allow-local-shell             (also allow a shell on this machine)
#   sudo bash /opt/prateek-lab/install.sh --upgrade      (new agent code, same key and hub, no key needed;
#                                                         every install keeps this script there)
#   ... | HUB_URL=https://<host> sudo --preserve-env=HUB_URL bash   (a hub other than labs.prateek.uk;
#                                                         Settings > Labs shows this form for it; sudo >= 1.8.21)
# The hub writes the key into the script it serves (the '@HUB_LAB_KEY@' slot below), so the key never passes
# through sudo, which logs the environment it keeps. LAB_KEY=<key> still works for a manual run, but sudo then
# logs it. Start the line with a space to keep it out of your shell history.
#
# What it does: checks Node 18+, systemd and a build toolchain, creates the system user prateek-lab (no login shell,
# in dialout where that group exists), unpacks the agent into a staging folder under /opt, runs npm install there AS
# prateek-lab (not root), then swaps it into /opt/prateek-lab (root-owned) and starts the unit. A failure after the swap
# puts the old tree back. The lab key lives in exactly one place: /etc/prateek-lab/lab.env (root, 0600), which the
# unit reads with EnvironmentFile= (systemd shows Environment= values to every local user; it does not show a
# file's contents). It is never printed, and the download reads it from a 0600 temp file, not the command line.
# HUB_URL (default https://labs.prateek.uk, https only) overrides where to download from and where the agent dials;
# --upgrade reuses the hub saved by the first install.
set -euo pipefail
SVC=prateek-lab
APP=/opt/prateek-lab
STATE=/var/lib/prateek-lab
DROPIN_DIR=/etc/systemd/system/$SVC.service.d
KEY_CONF=$DROPIN_DIR/key.conf   # points the unit at KEY_ENV; before 2026-12-04 it held the key itself
KEY_ENV=/etc/prateek-lab/lab.env
HUB_CONF=$DROPIN_DIR/hub.conf
HUB_URL_DEFAULT=https://labs.prateek.uk
say() { printf '%s\n' "$*"; }
die() { printf 'install.sh: %s\n' "$*" >&2; exit 1; }
# A saved setting (LAB_KEY, LAB_LOCAL_SHELL) from lab.env, or from an older install's key.conf.
saved() {
    local v=""
    [ ! -f "$KEY_ENV" ] || v=$(sed -n "s/^$1=//p" "$KEY_ENV" | head -n 1)
    [ -n "$v" ] || [ ! -f "$KEY_CONF" ] || v=$(sed -n "s/^Environment=$1=//p" "$KEY_CONF" | head -n 1)
    printf '%s' "$v"
}

work=""
stage=""
fresh_parent=""
old=""
done_ok=0
was_stopped=0
cleanup() {
    rc=$?
    if [ -n "$old" ] && [ "$done_ok" -ne 1 ] && [ -d "$old" ]; then
        rm -rf "$APP"
        mv "$old" "$APP" && printf 'install.sh: rolled back to the previous agent in %s\n' "$APP" >&2
        old=""
    fi
    if [ "$was_stopped" -eq 1 ] && [ "$done_ok" -ne 1 ]; then
        systemctl restart "$SVC" >/dev/null 2>&1 || printf 'install.sh: could not restart the old %s service\n' "$SVC" >&2
    fi
    [ -z "$work" ] || rm -rf "$work"
    [ -z "$stage" ] || rm -rf "$stage"
    [ -z "$fresh_parent" ] || rm -rf "$fresh_parent"
    [ "$done_ok" -ne 1 ] || [ -z "$old" ] || rm -rf "$old"
    exit "$rc"
}
trap cleanup EXIT

upgrade=0
local_shell=0
for arg in "$@"; do
    case "$arg" in
        --upgrade) upgrade=1 ;;
        --allow-local-shell) local_shell=1 ;;
        *) die "unknown option '$arg' (use --upgrade and/or --allow-local-shell)" ;;
    esac
done

[ "$(id -u)" -eq 0 ] || die "run this as root (put sudo before bash)."
[ "$(uname -s)" = Linux ] || die "this installer is for Linux with systemd."
command -v systemctl >/dev/null && [ -d /run/systemd/system ] || die "systemd is required and is not running here."
for tool in curl tar runuser pkill find; do
    command -v "$tool" >/dev/null || die "$tool is required and was not found."
done
command -v node >/dev/null || die "Node.js 18 or newer is required (https://nodejs.org); node was not found."
command -v npm >/dev/null || die "npm is required (it comes with Node.js)."
node_major=$(node -p 'process.versions.node.split(".")[0]')
[ "$node_major" -ge 18 ] || die "Node $(node -v) is too old: the agent needs Node 18 or newer."
node_bin=$(command -v node)
runuser_bin=$(command -v runuser)   # absolute, resolved before root is anywhere near a service-user-owned folder
node_real=$(readlink -f "$node_bin" 2>/dev/null || printf '%s' "$node_bin")
case "$node_bin $node_real" in
    /home/*|/root/*|*" /home/"*|*" /root/"*) die "node is at $node_real, which the service user cannot run; install Node system-wide (e.g. /usr/bin/node) and retry." ;;
esac
missing=""
command -v make >/dev/null || missing="$missing make"
command -v g++ >/dev/null || command -v c++ >/dev/null || missing="$missing g++"
command -v python3 >/dev/null || missing="$missing python3"
[ -z "$missing" ] || die "missing build tools for node-pty:$missing (e.g. apt install build-essential python3), then run this again."
if [ -x /bin/bash ]; then shell_bin=/bin/bash; elif [ -x /bin/sh ]; then shell_bin=/bin/sh; else die "neither /bin/bash nor /bin/sh exists."; fi

# --- key and hub -------------------------------------------------------------------------------------
hub_set=0
if [ -n "${HUB_URL:-}" ]; then
    hub_set=1
    hub_http="$HUB_URL"
elif [ "$upgrade" -eq 1 ] && [ -f "$HUB_CONF" ]; then
    hub_http=$(sed -n 's/^Environment=HUB_URL=//p' "$HUB_CONF" | head -n 1)
    [ -n "$hub_http" ] || die "no HUB_URL found in $HUB_CONF."
else
    hub_http="$HUB_URL_DEFAULT"
fi
hub_http="${hub_http%/}"
case "$hub_http" in
    wss://*) hub_http="https://${hub_http#wss://}" ;;
    https://*) ;;
    *) die "HUB_URL must be an https:// (or wss://) address; the lab key is never sent over plain http (got '$hub_http')." ;;
esac
hub_ws="wss://${hub_http#https://}"

# Filled in by the hub when it serves this script to a request that sent the key. A copy that was not served that
# way (the one kept in /opt) still has the placeholder, which counts as no key.
hub_key='@HUB_LAB_KEY@'
case "$hub_key" in @*@) hub_key="" ;; esac
if [ "$upgrade" -eq 1 ]; then
    [ -f "$KEY_ENV" ] || [ -f "$KEY_CONF" ] || die "--upgrade needs an existing install ($KEY_ENV not found); run without --upgrade."
    key=$(saved LAB_KEY)
    [ -n "$key" ] || die "no saved lab key in $KEY_ENV; reinstall with the command from the hub's Settings > Labs."
else
    key="${LAB_KEY:-$hub_key}"
    [ -n "$key" ] || die "no lab key. Copy the install command from the hub's Settings > Labs."
fi
unset LAB_KEY hub_key
case "$key" in *[!A-Za-z0-9._~+/=-]*) die "the lab key has characters this installer will not accept." ;; esac

umask 022
work=$(mktemp -d)
( umask 077; cat > "$work/curl.cfg" <<CFG
header = "Authorization: Bearer $key"
CFG
)

# --- download ---------------------------------------------------------------------------------------------
say "Downloading the agent from $hub_http ..."
curl -fsS --proto '=https' --proto-redir '=https' -K "$work/curl.cfg" "$hub_http/agent.tgz" -o "$work/agent.tgz" \
    || die "download failed from $hub_http/agent.tgz (wrong key, hub unreachable, or the agent package is not built there)."
rm -f "$work/curl.cfg"

# --- user -----------------------------------------------------------------------------------------------
if ! id -u "$SVC" >/dev/null 2>&1; then
    nologin=$(command -v nologin || true)
    useradd --system --home-dir "$STATE" --create-home --shell "${nologin:-/usr/sbin/nologin}" "$SVC" || die "could not create the user $SVC."
    say "Created the system user $SVC."
fi
if getent group dialout >/dev/null; then
    id -nG "$SVC" | tr ' ' '\n' | grep -qx dialout || usermod -aG dialout "$SVC" || die "could not add $SVC to the dialout group."
else
    say "Note: no dialout group here, so serial ports may not be reachable."
fi

# --- stage, build as the service user, then swap ---------------------------------------------------------
install -d -m 0755 /opt
if [ -f "/etc/systemd/system/$SVC.service" ]; then
    if systemctl is-active --quiet "$SVC"; then was_stopped=1; fi   # only a service that was running is restarted by a failed install
    systemctl stop "$SVC" || die "could not stop $SVC."   # also stops a crash-looping unit
fi
stage=$(mktemp -d /opt/.prateek-lab.XXXXXX) || die "could not create a staging folder under /opt."
tar -xzf "$work/agent.tgz" -C "$stage" --no-same-owner || die "the downloaded agent.tgz is not a valid archive."
[ -f "$stage/src/web/lab-agent.js" ] && [ -f "$stage/prateek-lab.service" ] || die "the agent package is incomplete."
# Root reads the unit template from its own copy, taken BEFORE the tree is handed to the service user.
tar -xzOf "$work/agent.tgz" prateek-lab.service > "$work/unit.tmpl" || die "could not read the unit from agent.tgz."
mkdir "$stage/.home" "$stage/.npm-cache"
chown -R "$SVC" "$stage"
say "Installing dependencies as $SVC (this compiles node-pty and may take a minute) ..."
proxy=()
for v in http_proxy https_proxy no_proxy HTTP_PROXY HTTPS_PROXY NO_PROXY; do
    [ -z "${!v:-}" ] || proxy+=("$v=${!v}")
done
# shellcheck disable=SC2016  # the $1 is for the inner sh, on purpose
"$runuser_bin" -u "$SVC" -- env -i PATH="$PATH" HOME="$stage/.home" npm_config_cache="$stage/.npm-cache" ${proxy[@]+"${proxy[@]}"} \
    sh -c 'cd "$1" && exec npm install --omit=dev --no-audit --no-fund --loglevel=error' _ "$stage" \
    || die "npm install failed (needs make, g++, python3 and network access to the npm registry); nothing was changed."
pkill -KILL -u "$SVC" || true   # nothing of the service user may outlive the build and touch the tree
rm -rf "$stage/.home" "$stage/.npm-cache"
# Copy the built tree into fresh inodes made by root: no open descriptors, hardlinks, setuid bits or
# service-user-owned files can come along (a foreign inode in the tree is refused above, first). -o = do not restore the archive's owner (GNU and busybox tar agree).
foreign=$(find "$stage" ! -user "$SVC" -print -quit)
[ -z "$foreign" ] || die "the build left a file not owned by $SVC ($foreign); nothing was changed."
fresh_parent=$(mktemp -d /opt/.prateek-lab.fresh.XXXXXX) || die "could not create a folder under /opt."   # 0700, root only
fresh="$fresh_parent/app"
install -d "$fresh"
tar -C "$stage" -cf - . | tar -C "$fresh" -xof - || die "could not copy the built agent."
rm -rf "$stage"
stage=""
chown -R root:root "$fresh"
chmod -R u+rwX,go+rX,go-w,a-s "$fresh"
leftover=$(find "$fresh" \( ! -user root -o \( ! -type l -perm -0002 \) -o -perm /6000 \) -print -quit)
[ -z "$leftover" ] || die "the staged agent has a file not owned by root, writable by others, setuid or hardlinked ($leftover); nothing was changed."

if [ -d "$APP" ]; then
    old_path="$APP.old.$$"
    rm -rf "$old_path"
    mv "$APP" "$old_path"
    old="$old_path"
fi
mv "$fresh" "$APP" || die "could not move the new agent into $APP."

# --- unit and drop-ins ---------------------------------------------------------------------------------
install -d -m 755 "$DROPIN_DIR"
sed -e "s|@NODE@|$node_bin|" -e "s|@SHELL@|$shell_bin|" "$work/unit.tmpl" > "/etc/systemd/system/$SVC.service"
chmod 644 "/etc/systemd/system/$SVC.service"

# A fresh install allows the local shell only with --allow-local-shell; --upgrade keeps what was there (or adds it).
shell_on=$local_shell
if [ "$upgrade" -eq 1 ] && [ "$(saved LAB_LOCAL_SHELL)" = on ]; then shell_on=1; fi
install -d -m 700 -o root -g root "$(dirname "$KEY_ENV")"
( umask 077; cat > "$KEY_ENV.new" <<ENV
LAB_KEY=$key
ENV
)
[ "$shell_on" -eq 0 ] || echo 'LAB_LOCAL_SHELL=on' >> "$KEY_ENV.new"
chown root:root "$KEY_ENV.new"
chmod 600 "$KEY_ENV.new"
mv -f "$KEY_ENV.new" "$KEY_ENV"
printf '[Service]\nEnvironmentFile=%s\n' "$KEY_ENV" > "$KEY_CONF"   # no secret here any more
chmod 644 "$KEY_CONF"
if [ "$hub_set" -eq 1 ]; then
    printf '[Service]\nEnvironment=HUB_URL=%s\n' "$hub_ws" > "$HUB_CONF"
    chmod 644 "$HUB_CONF"
elif [ "$upgrade" -eq 0 ]; then
    rm -f "$HUB_CONF"   # a fresh install with no HUB_URL means the default hub, not a stale saved one
fi

systemctl daemon-reload
systemctl enable "$SVC" >/dev/null || die "systemctl enable $SVC failed."
systemctl restart "$SVC" || die "could not (re)start $SVC (see: journalctl -u $SVC)."
done_ok=1

if [ "$shell_on" -eq 1 ]; then shell_state="on"; else shell_state="off"; fi
say "Installed. The lab agent is running as $SVC (local shell: $shell_state)."
say "Logs: journalctl -u $SVC -f"
