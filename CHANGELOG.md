# Changelog

All notable changes to Prateek-Term are documented in this file.

Format follows [Keep a Changelog](https://keepachangelog.com/en/1.0.0/).

---

## [1.5.0] — unreleased

> Shipping for testing as **1.5.0-rc.4** (2026-09-08), plus the post-rc.4 fixes
> listed below. This section becomes the final 1.5.0 entry once the release
> candidate is verified on all three platforms.

The cross-platform release. Everything from the `1.5.0` betas and earlier release
candidates below, plus **installation through a package manager on all three
platforms**, a **startup check for the tools the app shells out to**, and a set
of jump-host and profile-editor fixes found by testing on real Windows, Linux
and embedded hardware.

### Added

- **Prateek-Term in a browser (preview).** `src/web` serves the same interface from a server (a Raspberry Pi in testing) behind a Cloudflare Tunnel and Cloudflare Access. Nothing is served without a verified Access sign-in. Each signed-in person has their own profiles, settings and session on the server; passwords and keys are never sent to the browser, and commands are built on the server from the stored profile. Local terminals open a shell on the server and can be turned off per person (Settings → General, web only). Import and export use the browser's file picker. Not yet in the browser: serial, file transfer, port forwarding and the MCP endpoint.
- **An MCP endpoint on the web server (preview).** AI agents reach the same devices through the server at the root of its own hostname (Streamable HTTP), behind its own Cloudflare Access application. Agents sign in with a Cloudflare Access service token, linked to a person in `service-tokens.json`, and act only for that person: their profiles with AI access, their own sessions, their local-terminal setting. Tools: `list_profiles`, `list_sessions`, `connect`, `run_command`, `send_input`, `read_output`, `get_status`, `disconnect`, `roll_call`. Not yet: file transfer, serial, adding or removing profiles.
- **Device reservations on the web server (preview).** Right-click a device to reserve it for 30 min, 1 h, 2 h or 4 h; extend up to 8 hours ahead, or release it. While it is reserved, nobody else can open a new connection to it, from the browser or through an agent. The server enforces this, by its own clock. A ring beside the AI button shows the time left: green for yours (yellow near the end), red with a lock for someone else's. Five minutes before yours ends, a notice offers to extend it. Sessions that were already open stay open, and get a notice in the terminal. Admins (`ADMIN_EMAILS`) can release anyone's reservation. Agents get `reserve_device` and `release_device`, and `list_profiles` shows who holds each device. A reservation is exclusive: there is no shared mode.
- **Lab members and roles (web).** Signing in through Cloudflare Access now only proves who you are; the lab's member list decides what you may do. Hub admins (`ADMIN_EMAILS`) and lab admins add or remove people, change roles (member or admin), and approve or decline requests from **Settings → Lab** or **Members…** on the lab name (right-click), where a badge counts pending requests. Settings → Lab also renames the lab; members see the lab and their role there. Someone signed in who isn't a member sees "You're not in <lab> yet" with **Request access**, and the server refuses everything else, from the page and from agents (MCP `roll_call` says why). Removing someone closes their open terminals, serial ports and agent sessions and releases their reservations; an open page drops to the no-access screen. A lab always keeps at least one admin. Kept in `shared/members.json`; a file that can't be read stops the server rather than letting everyone in or locking everyone out silently.
- **Several labs behind one hub (web).** Lab agent (one-command install), Settings → Labs, lab switcher, and one MCP across all your labs. A hub admin adds a lab in **Settings → Labs** and gets its install command once; run on the lab's Linux machine, it installs an agent that dials out to the hub, so the lab needs no open port. The agent runs as the unprivileged user `prateek-lab` (never root); upgrade it with `sudo bash /opt/prateek-lab/install.sh --upgrade`. The lab name in the sidebar becomes a switcher once you are in more than one lab, and an offline lab says since when. Agents reach every lab of theirs through the one MCP endpoint: `connect` finds the lab that holds the profile (or takes `lab`), session ids carry their lab, and a slow lab is skipped after 5 s instead of stalling the others. Deploying needs a Cloudflare Tunnel hostname `labs.prateek.uk` with an Access **Bypass** policy (agents authenticate with their lab key, not Access).
- **Web title shows the web client's own version:** "Prateek-Term alpha v0.0.1" instead of the placeholder "vweb (Milestone 1)".
- **Named lab (web, first step towards several labs behind one sign-in).** The sidebar title on the web is now the lab's name (for example "Prateek's Lab") instead of "Hosts". An admin (`ADMIN_EMAILS`) double-clicks it to rename the lab, and every open page updates. Agents see the lab in `list_profiles` and `roll_call`, and `connect`, `reserve_device` and `release_device` accept an optional `lab`; a name that isn't this lab is refused. Set the first name with `LAB_NAME` or by renaming; it's kept in the data folder as `shared/lab.json`. The desktop app still says "Hosts".
- **Serial ports on the web server (preview).** Serial profiles now open in the browser, on ports attached to the server (USB serial `/dev/ttyUSB*` and `/dev/ttyACM*`). The port list uses the stable `/dev/serial/by-id/…` names. The server opens the port stored in the profile and ignores any port the browser sends. One person can have a port open at a time; anyone else is told who has it, or that another program on the server has it. Reservations apply. Only the person who opened a port sees its output and can type into it; closing the page closes the port. Agents can't open serial ports over MCP yet.
- **"Signed in as" in the web title bar.** Shows the Cloudflare Access email the page acts for. Two windows signed in as the same account are the same person to the server, so they share reservations.
- **Resizable host sidebar.** Drag the divider between the host list and the terminal to make room for long profile names. It stays between 160 and 600 px, and never more than 60% of the window. The terminal refits as you drag. The width is saved, a double-click on the divider resets it, and the arrow keys move it when it has focus.
- **Delete several profiles at once.** Select hosts in the sidebar: click, ⌘/Ctrl-click to add or remove one, or Shift-click for a range. Then right-click any selected host and choose **Delete N profiles…**, or press Delete (⌘⌫ / Ctrl+Backspace). One confirmation lists the names; on the web it also warns that the list is shared with everyone. Esc clears the selection. The built-in local terminal can't be selected.
  - **`prateek-term-mcp`, the installable client** (`src/web/client`). A dependency-free local MCP server that Claude Code runs; it forwards each call to the endpoint as you. People sign in with their own Cloudflare Access login (the first call, or `install.sh`, runs `cloudflared access login` and a browser opens once). Headless runners set `CF_ACCESS_CLIENT_ID` / `CF_ACCESS_CLIENT_SECRET` instead. `package.sh` builds the release folder (client, `install.sh`, `SHA256SUMS`); `install.sh` verifies the checksums, checks Claude Code, Node 18+ and `cloudflared` (offering Homebrew on macOS), installs to `~/.local/share/prateek-term-mcp/<version>/` and registers it as `prateek-term-pi`.
- **Choose what to export.** Export JSON and Export SSH Config first list your profiles (all ticked) with select all/none and your tags as one-click selections.
- **Exports work on another computer.** A JSON export now carries each key-file profile's key content (and names any key file it could not read), and fills an empty SSH username with this computer's login name — what ssh used here. Importing a JSON file now updates profiles that already exist instead of skipping them.
- **`roll_call`, an MCP self-check.** One tool call checks every link the other tools depend on (this server and its version, the token file, the app's bridge, whether the app accepts the token, which profiles have AI access, and optionally whether a device's `host:port` answers from this computer) and reports each as present, absent with the exact fix, or skipped because it depends on something absent. It turns "Cannot connect" or "Unauthorized" into the one step that fixes it.
- **Install with one command, on every platform.** No more hand-downloading from the releases page:
  - **macOS** — a Homebrew cask: `brew tap tripathiprateek/prateek-term && brew install --cask prateek-term`
  - **Linux** — `curl -fsSL …/install.sh | sh` (AppImage, with a `.deb` fallback where the AppImage runtime is unusable). Takes `--channel stable|rc`, `--version vX.Y.Z`, `--with-deps` and `--uninstall`.
  - **Windows** — a Scoop bucket: `scoop install prateek-term`, or `install.ps1` for a Scoop-free install.
  - Every release now publishes **`SHA256SUMS`**, which all three installers verify against.
- **Release channels** (Settings → General → Updates) — *Automatic* follows release candidates only if you are already running one, so installing an RC opts you in and you still get the final release when it ships. *Stable only* and *Include release candidates* override that.
- **Startup environment check.** A banner appears when something the app depends on is missing or too old, listing each tool, what it is for, and how to install it — with a one-click **Install** button that opens a local tab pre-typed with the correct command for your package manager (`brew`, `apt`, `dnf`, `pacman`, `winget`). Nothing is executed until you press Enter.
  - It only warns about tools **your** setup actually uses: `telnet` for a telnet profile, `sshpass` for a password jump host, `cloudflared` for a Cloudflare Access profile, `node` when MCP is enabled. `ssh` is always checked.
  - Versions are checked, not just presence, so an OpenSSH or `cloudflared` too old for a feature is reported as *outdated* rather than silently failing later.
- **Health checks** beyond missing binaries:
  - **A dead SSH agent is detected.** When `SSH_AUTH_SOCK` points at a socket with no agent behind it, `ssh` hangs indefinitely during authentication — the failure mode looks like a network problem and is nearly impossible to diagnose from the terminal. The app now probes the agent at startup (with a timeout, so a broken agent can never delay launch) and tells you what to fix.
  - **`~/.ssh` permissions** are audited on macOS/Linux — a group-writable key or directory makes OpenSSH refuse the key without explanation.
- **Default Shell** (Settings → General) — choose which shell new local tabs open, from the shells actually installed on the machine. *System default* follows your login shell (`$SHELL`); existing tabs keep the shell they started with.

### Fixed

- **Lab key no longer lands in sudo's log on a lab machine (#15).** The hub writes the key into the `install.sh` it serves, so the install command is `curl … | sudo bash` and no key passes through sudo's environment.
- **Lab key no longer readable by other local users (#16).** It lives in `/etc/prateek-lab/lab.env` (root 0600) read via `EnvironmentFile=`, instead of `Environment=`, which `systemctl show` prints to anyone.
- **Made-up key ids can no longer force unlimited signing-key fetches (#17).** At most one forced refetch per 30 s; concurrent requests share it.
- **An unreadable agent package answers 500, not "not built" (#18).**
- **Desktop profiles file (saved passwords) is owner-only (#19).** Written 0600; an older 0644 file is tightened on the next save.
- **New web and lab tests no longer fail on Windows CI (#21);** coverage gaps filled across web, labs, MCP and desktop (#22).
- **`get_status` reported an answered prompt as still waiting.** The input-prompt and shell-prompt checks matched any line in the last 512 characters, so after a `(yes/no)?` was answered the session kept reading `waiting_for_input`, and a shell prompt further up read as `idle` while a command was still printing. Both now look only at the line the cursor is on. Same for `run_command` deciding a timed-out command is waiting for input.
- **A terminal that failed to open did so silently.** When creating the terminal failed, the error escaped `createTab` and the tab showed nothing. The tab now says why in red.
- **A stored password could stay armed on an MCP session.** SSH sessions opened over MCP typed saved passwords at the prompt but never stopped watching: if a key login succeeded and the password was never asked for, the next output containing the word "password" (a `grep`, a `passwd` message) would have typed the stored password into the shell. Found by reading the code, not observed. MCP sessions now share the window tabs' typing, which disarms after the last password or a two-minute safety timeout.
- **Serial sessions opened over MCP could not be used.** `connect` returned `serial-mcp-<epoch>` and `list_sessions` listed it, but the guard in front of the per-session tools accepted only digits, so every `run_command`, `read_output`, `get_status`, `send_input` and `disconnect` refused it before any lookup happened, and the port could be opened but never read. The same guard skipped validation when `session_id` was missing, so an absent id went into the URL as the literal `undefined` and came back as a misleading "Session not found". It now accepts both id shapes, still rejects path traversal, and names a missing or malformed id in the error. A rejected id is also logged with what was asked for and what the bridge holds, so the next report can be diagnosed from the log.
- **A new build never reached the MCP server that AI clients actually run.** The server is deployed as a copy outside the app bundle, and that copy was written only by the Register button, so upgrading left every registered client on the previous server until someone re-registered. Worse, the running server is a child of the AI client, not of the app, so even a refreshed file was ignored: seven server processes from three clients, the oldest two days old, were found running against an app restarted twice since. The server now has a version (a content hash of its own file, reported as `serverInfo.version` and at startup, replacing a hardcoded `1.0.0`); the app compares it at launch and atomically refreshes the copy when it differs, and each running server notices that its file's contents changed, answers once with an explanation, and exits. A client that restarts stdio servers then picks up the new code; one that does not needs a reconnect. A server never exits while a call is in flight, and re-copying identical bytes (the Register button) is ignored. Launch never creates a copy for someone who has not registered, and a failed refresh cannot stop the app starting. Settings → AI / MCP now shows which server file clients launch, its version, and whether it matches the running build, so "is my client on the new code?" no longer needs `ps`.
- **A successful MCP upload was reported as a failure.** The bridge decided whether an SCP transfer had worked by grepping the output text for `permission denied|no such file|connection refused|lost connection`. That buffer is a PTY, so it carries the remote shell's chatter as well as scp's own — a Raspberry Pi whose `en_US.UTF-8` locale was never generated greets every connection with `setlocale: … No such file or directory`, which matched. Every upload to that device answered HTTP 500 while delivering the file perfectly. The converse was equally wrong: a transfer that genuinely failed without printing one of those four phrases was reported as a success. Transfers are now judged on scp's exit code, as the drag-and-drop path always has been, and a download additionally has to produce the file. A transfer that never exits is a failure that says so.
- **An MCP file-transfer failure said only `HTTP 500`.** The bridge reports the reason in `output`, but the client read only `error` before falling through to the bare status line, discarding the one field that explained the failure. It now falls back through `error` → `output` → status, so scp's actual message reaches the caller.
- **Every window wrote the same `session.json`, and an empty one deleted it.** Each window runs the same renderer, so all of them wrote the single session file. Tear a tab off an 11-tab window and quit, and whichever window's `beforeunload` landed last became the entire saved session. Worse, a secondary window starts empty by design, and the renderer read "no tabs" as "the user closed everything" and cleared the file — so closing an unused **New Window** deleted a session it had never touched. The file now has exactly one owner, guarded in the main process where the primary window is actually known. Tabs in a torn-off window are consequently not persisted; multi-window restore is separate work.
- **A detached tab froze, and closing the first window killed every session.** Tearing off a tab disposed it as soon as the new window was *requested*, but the new window cannot adopt the PTY until its renderer has booted — 2.7 s in the reported case. Output produced in that gap was dropped. An idle shell emits nothing, which is why plain tabs tore off cleanly; `screen`, `tmux` and `vim` send only incremental updates, so one lost delta left the new window on a stale frame forever. The main process now holds a released PTY's output until someone adopts it and replays it in order. Serial tear-off is refused rather than silently destroying the session.
- **MCP `connect` could hand back a local shell instead of the device.** Reported after ~14.5 h of intermittent failures: connecting with a saved SSH profile "opened" a session that was actually a local login shell, with no host, no protocol and no warning. Two paths produced it — a missing `profileName` fell through to an inline default of `local`, and a saved *serial* profile fell through the SSH command builder. Both now refuse: omitting both `profileName` and `protocol` is an error, and a serial profile opens the port it names. `connect({protocol:'local'})` still opens a local shell, because that is a deliberate request rather than an accident. Also: `GET /sessions` now distinguishes `pty`, `serial` and `closed` (a closed SSH session used to be labelled a serial port), dead session buffers are reaped after a five-minute grace period instead of being kept for the life of the app, and the remote-hostname probe reports a warning rather than presenting whatever landed on the PTY as the host.
- **The debug log we ask users to send us contained their passwords.** A password jump host is driven by an embedded `sshpass -p <password>` inside the ProxyCommand, and four logging call sites printed a full argv. The log on the reporting machine held 309 such lines. Redaction now happens inside `dbgLog` itself rather than at each call site, so a log line added later cannot reintroduce the leak; `sshpass -f <file>` names a temp file, not a secret, and stays readable.
- **A jump hop answered by `sshpass` stranded the password queue.** On macOS and Linux `sshpass` answers the jump hop inside the ProxyCommand's own PTY, so that prompt never reaches the terminal being watched and its queued entry was never consumed. The cwd reporter gates on the queue being empty, so it was never injected: the tab's remote working directory stayed unknown and a dropped file went to the remote `~/` instead of the directory on screen. The same stranded entry was also a credential leak — with one entry left, any later output containing the word "password" could auto-type the jump host's password into the already-logged-in target shell.
- **`install.sh` verified the AppImage and then installed the `.deb`.** On arm64 Linux the bundled AppImage runtime cannot start, so the script falls back to the `.deb` — which went from the network straight into `dpkg-deb -x` with no check, directly beneath a "Checksum verified." line that referred to the discarded AppImage. The app is not code-signed on any platform, so `SHA256SUMS` is the only integrity guarantee a `curl | sh` user gets; it now covers whatever actually lands on disk, and fails closed when a filename is missing from the manifest.
- **The release page named files that were never uploaded.** `rc.4` told readers to look for `Prateek-Term-<v>-arm64.dmg` and `Prateek-Term-<v>.AppImage`; neither exists, as the templates emit `…-mac-arm64.dmg` and `-x86_64`. Both tables now list real filenames, and a test renders the `artifactName` templates and asserts every filename quoted in CI config and release notes is one CI actually produces.
- **The update check could not see release candidates — or a hotfix.** `isVersionNewer()` stripped pre-release suffixes before comparing, so anyone running `1.5.0-beta.2` was offered neither `1.5.0-rc.1` nor the final `1.5.0`: they would have been stranded until `1.5.1`. Comparison now implements full SemVer 2.0 precedence (including numeric identifier ordering, so `rc.10` correctly beats `rc.2`). Separately, the GitHub releases API is date-ordered, so a `1.4.x` hotfix published after `1.5.0` was being offered as an "update" — the newest release is now chosen by version, not by date.
- **Editing a profile destroyed its password and its AI access.** Two independent bugs in the same save path: the auth-type buttons were located with an unscoped selector that also matched the jump-host buttons, so saving a profile blanked the device password; and the save *replaced* the stored profile instead of merging into it, dropping `aiEnabled` (and anything else not present on the form) on **every** edit. Editing a profile now preserves every field it does not touch.
- **A jump-host connection typed the wrong password at each hop.** The password was tracked as a single pending value, so the jump host could be answered with the target's password and vice versa. Each hop now has its own queued credential, which also means the target device's password is never sent to the jump host.
- **Jump hosts failed on Windows** with `CreateProcessW failed error:2` — the proxy command named `sshpass`, which does not exist on Windows. Windows now uses OpenSSH's own `-W` stdio forwarding for the hop, and `sshpass` is no longer listed as a dependency there (it was shown as "missing" next to a hint saying it is unavailable — a problem the user could not fix).
- **Password jump hosts hung before the password prompt.** The inner `ssh` tried publickey and agent authentication first; with a dead agent socket that blocks forever. Password jump hosts now force `PreferredAuthentications=password`, `PubkeyAuthentication=no` and `IdentityAgent=none`.
- **The MCP bridge had the same wrong-password bug** as the terminal path, and is now driven by the same per-hop credential logic.
- **The cwd reporter broke shells on embedded devices.** The OSC 7 injection fired on a fixed 1.5 s timer, which raced with slow logins, and used a tty line-kill that shredded any unconsumed input — producing `-sh: syntax error: unexpected "("` on BusyBox/dropbear devices. It now waits for an actual shell prompt (never a password prompt) and never line-kills.
- **The version and build number were missing from the titlebar** — they are now set before anything else in startup, so a later failure cannot leave the titlebar blank.
- **`package.json` declared the license as MIT** while `LICENSE` is PolyForm Noncommercial 1.0.0. The manifest now matches the actual license, and a test keeps the two in sync.
- **Release artifacts collided.** The macOS and Windows ARM64 builds produced the same filename, so `v1.5.0-rc.1`'s "Windows arm64" zip actually contained the macOS `.app`. Artifact names are now explicit and arch-suffixed on every platform, and the AppImage carries its architecture.
- Numerous fixes to the installers themselves, all found on real machines rather than in CI: `install.sh` now works with `wget` (stock Ubuntu Desktop has no `curl`) and falls back to the `.deb` where the arm64 AppImage runtime cannot start; `install.ps1` had four separate failures on a real Windows box (wrong asset name, PowerShell 5.1's `-UseBasicParsing`, JSON tag extraction, and a `Byte[]` response body).

### Changed

- **Saved SSH passwords are now typed by the main process, not the window.** The window used to receive each profile's passwords and type them at the prompt itself. Main now looks the profile up by id, fills in any password the window did not send, and answers each `user@host's password:` prompt with that hop's own password, so a window (a browser, in the coming web client) never needs to hold one. The window still waits for authentication before injecting its cwd reporter, and tells main to stop the moment it sees a shell prompt.
- **Terminal sessions moved out of `main.js` into `session-manager.js`**, with no change in behaviour. Which window owns a terminal, where its output goes, tab tear-off and window-close cleanup now live in one module with no Electron dependency, so a headless server can reuse them. Source-text tests that pinned this logic inside `main.js` became behaviour tests against the module.
- **CI gained a release guard** — a tag is rejected unless it matches `package.json` and has the expected `vX.Y.Z[-rc.N]` shape, so a mistyped tag fails in seconds instead of publishing a mislabelled release. A `publish-managers` job then updates the Homebrew tap and Scoop bucket with the new version and checksums automatically.
- Artifact filenames are deterministic and always arch-suffixed (electron-builder omits `-x64` by default, which all three installers depend on).

### Known limitations

- **macOS builds are Apple Silicon only.** The cask declares `depends_on arch: :arm64`, so an Intel Mac gets a clear error instead of an app that cannot launch.
- **Not code-signed.** macOS is ad-hoc signed but not notarized, so Gatekeeper may refuse the first launch (`xattr -dr com.apple.quarantine /Applications/Prateek-Term.app`, or right-click → Open). The Windows `.exe` is unsigned and triggers SmartScreen — Scoop and `install.ps1` avoid this by extracting a zip. Verify any download against the published `SHA256SUMS`.
- **The Linux `.deb` is a manual install**, deliberately not driven by `install.sh`: under `dpkg`, `1.5.0-rc.1` sorts as *newer* than the final `1.5.0`, so apt would refuse the upgrade to stable.
- **Windows has no `sshpass`**, so SCP/SFTP **password** auth (drag-drop upload, MCP `upload_file`) is unavailable there — use **key auth** on Windows. Interactive SSH terminal password auth, including through a jump host, works on every platform.

---

## [1.5.0-beta.2] — 2026-07-30

Cross-platform release. Prateek-Term, previously macOS-only, now runs natively on **macOS, Windows, and Linux**, with per-OS native integrations and installers for every platform.

### Added

- **Windows & Linux support** — runs natively on Windows 10+ and modern Linux desktops. A single platform-resolver layer centralizes every per-OS decision (shell selection, `PATH`, config-file locations, SSH agent socket, browser/binary discovery), so behavior is correct on each OS.
- **Native OS integrations, per platform**:
  - **macOS** — become the system default terminal + a Finder Quick Action.
  - **Windows** — an **"Open in Prateek-Term"** entry in the File Explorer folder (and folder-background) right-click menu.
  - **Linux** — a `.desktop` application entry, the `prateekterm://` URL handler, and a Nautilus right-click **"Open in Prateek-Term"** script; the app icon is installed into the user icon theme so it shows in the dash.
- **Installers for every platform** — Windows **NSIS installer** + **portable `.exe`**, Linux **AppImage** + **`.deb`** (each for x64 and arm64), plus the existing macOS `.dmg` + `.zip` (Apple Silicon).
- **Duplicate profile** — right-click any saved connection → **Duplicate** to clone it with every detail (host, port, username, password, identity/PEM key, actions, tags, and all options — SSH flags, jump host, port-forwards, Cloudflare, SCP settings) under a suggested unique name, opened for a quick rename.
- **Cloudflare Access sign-in preflight** — connecting a Cloudflare Access SSH profile now checks for a valid `cloudflared` token first and, if it's missing or expired, offers a **one-click browser login** before connecting (the SSH ProxyCommand runs `cloudflared` non-interactively and can't log in on its own). Connection failures are translated into actionable hints (TLS-inspecting firewall, login required, or origin unreachable).

### Changed

- **Keyboard shortcuts** accept `Ctrl` on Windows/Linux and `⌘` on macOS; window chrome, shortcut glyphs, and UI copy (Finder / File Explorer / file manager) adapt per platform.
- **CI** builds every OS/arch on its own native runner — including `windows-11-arm` and `ubuntu-24.04-arm` — and publishes all artifacts to the GitHub Release on a `v*` tag.
- The **user guide** and in-app copy are now cross-platform and version-free.

### Fixed

- **Windows SSH connections** — node-pty's ConPTY backend does not search `PATH`, so a bare `ssh`/`scp`/`sftp` failed with *"File not found"*. Bare command names are now resolved to their full OpenSSH path on Windows (no-op on macOS/Linux).
- **Serial ports & node-pty native bindings** are unpacked from the app archive so they load correctly in packaged builds on every platform (serial ports were unusable on Windows/Linux before).
- **Linux dash icon** — the app icon now appears in the dash/taskbar: it's bundled at runtime and the `.desktop` `StartupWMClass` matches the window class. The in-app "register" no longer writes an icon-less entry that shadowed the installed one.
- **Linux middle-click double-paste** — middle-click pasted the same text twice (the OS X11 primary-selection paste plus the app's clipboard paste). The native paste is now suppressed on Linux so middle-click pastes exactly once.
- **SSH cwd reporter can no longer hang the terminal** — the OSC 7 working-directory injection now holds user input during its brief echo-off window (flushing it immediately after) and always restores terminal echo, so typing or pasting on connect can't corrupt the line or leave input invisible.
- **Tab tear-off** — dragging a tab into a new window no longer reopens the entire previous session on top of it; secondary windows (tear-off, New Window, `prateekterm://…target=window`) start with just the intended tab.
- **MCP "Copy Config JSON"** produced a macOS-only `/Applications/…` path that was broken on Linux and Windows; the snippet's command and server path are now resolved for the current OS.
- **Copy-paste-safe command echo** — the shown SSH command quotes the `ProxyCommand` value, so pasting it into a shell no longer splits (which made `cloudflared` run bare with *"unable to find config file"*).
- **Command-lookup hardening** — bare command resolution on Windows never shells out for names containing metacharacters; the MCP-bridge working directory uses `os.homedir()` (was Unix-only `$HOME`).

### Known limitations

- **Windows** has no `sshpass`, so SCP/SFTP **password** auth over the MCP bridge and drag-drop upload is unavailable there — use **key auth** on Windows. Interactive SSH terminal password auth works on every platform.

---

## [1.4.0] — 2026-06-24

### Added

- **Jump Host / ProxyJump** — new form section in SSH profiles. Tunnel through an intermediary SSH host to reach devices that are not directly reachable (e.g. Mac → Raspberry Pi → router). Three authentication modes are supported for the jump host:
  - *Agent / Ask* — use the SSH agent or fall back to interactive prompt
  - *Key File* — specify a separate identity file for the jump hop
  - *Password* — password-based auth via `sshpass` (requires `sshpass` installed)
  - Jump Host and Cloudflare Access are mutually exclusive; enabling one disables the other.

- **Chrome proxy filter (Include / Exclude)** — each dynamic (SOCKS5) port-forward rule gains an *All traffic / Include only / Exclude* selector that controls which hosts Chrome routes through the tunnel:
  - *Include only* — only listed hosts/CIDRs/wildcards are tunnelled (via an inline PAC script); everything else goes direct.
  - *Exclude* — everything is tunnelled except the listed hosts (Chrome `--proxy-bypass-list`).
  - Supports exact IPs, CIDR (`192.168.2.0/24`), and wildcards (`*.company.com`). Saved per rule.

- **Launch Chrome from the sidebar** — profiles with an enabled dynamic SOCKS5 rule now show a one-click Chrome-launch icon next to the **AI** chip, so you can open a proxied Chrome without entering the profile editor.

- **Collapsible sidebar** — collapse/expand the Hosts sidebar via the header chevron, a floating expand rail, or `⌘B`. The collapsed state persists across restarts.

- **MCP `add_profile` / `remove_profile` tools** — create and delete connection profiles over MCP. New profiles default to AI access *off*; `remove_profile` refuses to delete a profile with active sessions unless `force: true`. Both broadcast a live sidebar refresh.

### Fixed

- **`ctrl+r` reverse history search** — SSH terminal injection now saves the full terminal state with `stty -g` before disabling echo, then restores the exact saved state after. The previous approach (`stty echo`) only restored the `ECHO` flag, leaving readline `ICANON` flags broken and causing `ctrl+r` to malfunction after the first injection.

- **SCP to dropbear / legacy devices** — MCP file transfers now reuse the same flag builder as the SSH terminal, so `HostKeyAlgorithms=+ssh-rsa` is applied. Uploads to devices that only offer `ssh-rsa` host keys (e.g. Lantronix E210) no longer fail with *"no matching host key type found"*.

- **SSH password auto-type** — the one-shot password injection now clears the pending password before it fires, so a wrong-password retry prompt no longer re-sends the same password in a loop.

- **MCP `connect` tool `port` schema** — the `port` parameter was typed as `number`, which rejected serial device paths such as `/dev/tty.usbserial-0001`. The parameter is now split into:
  - `port` (number) — TCP port for SSH connections
  - `serialPort` (string) — device path for serial connections

### Changed

- **Smart Save button** — opening an existing profile shows **Close**; the button switches to **Save** on the first edit (including Browse/Clear and toggle-button changes), flashes **Saved ✓** after saving, then reverts to **Close**.

- **AI/MCP access toggle** — replaced the `"ai"` tag convention with a dedicated per-profile toggle button in the sidebar. Every profile now shows a small **AI** chip: grey when off, green when active. Click to toggle; saves instantly. The `"ai"` tag no longer grants MCP access.

- **Identity File field** — now accepts typed or pasted paths directly in addition to the Browse button. Tilde (`~`) expansion is applied automatically.

- **Tag auto-persist** — adding or removing a tag on an existing saved profile now saves immediately without requiring a separate click of *Save Profile*.

---

## [1.3.0] — 2026-05

### Added

- **Cloudflare Access** — zero-trust SSH tunnelling via `cloudflared access ssh` proxy, configured per profile.
- **OSC 7 CWD tracking** — terminal emits `OSC 7` working-directory sequences; drag-drop SCP uploads land in the active remote directory automatically.
- **Right-click context menu** — copy, paste, and selection actions available from the terminal context menu.
- **Debug log rotation** — log files are capped and rotated to prevent unbounded disk usage.
- **Tab session restore fixes** — local tabs reopen in the exact directory they were closed in.
- **Tab groups** — visually group and colour-code related tabs.

---

## [1.2.1] and earlier

See `git log` for earlier version history.
