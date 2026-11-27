# MCP Integration

How Prateek-Term exposes its terminals to AI assistants: the architecture, the
surface it exposes, the security model, and how it is deployed.

This describes the code as it behaves today. Where something is a known rough
edge it is marked **Caveat** rather than quietly omitted.

For the end-user walkthrough see [user-guide.html](user-guide.html) §11; for a
quick tool reference see the table in [`../README.md`](../README.md).

---

## 1. Why this exists

Prateek-Term manages SSH, serial, telnet and local sessions to real hardware —
embedded boards, routers, Raspberry Pis, cloud hosts. Those sessions are
long-lived, authenticated, and often sit behind a jump host. An AI assistant
that wants to help with that hardware has two bad options: re-implement SSH and
credential handling itself, or drive a terminal UI it cannot see.

MCP gives it a third. The assistant asks Prateek-Term to open a session using a
profile the user already configured, then runs commands in it. Credentials stay
in the app. The user decides, per profile, whether AI may touch it at all.

The product boundary is deliberate: **the assistant never receives a
credential.** It names a profile; the app connects.

---

## 2. Architecture

Two processes, not one.

```
┌─ AI client (Claude Code, Claude Desktop, …) ──────────────────────┐
│   spawns, and owns the lifetime of ↓                              │
└───────────────────────────────────────────────────────────────────┘
          │ stdio — MCP JSON-RPC
          ▼
┌─ src/mcp/server.js ───────────────────────────────────────────────┐
│  Standalone Node process. Stateless, thin.                        │
│  14 tools. One call → one HTTP request; roll_call makes several.  │
│  Re-reads the bearer token from disk on every request.            │
└───────────────────────────────────────────────────────────────────┘
          │ HTTP to 127.0.0.1:29419, Bearer token
          ▼
┌─ src/main/http-bridge.js  (inside the Electron main process) ─────┐
│  Plain Node http server. No Express, no middleware.               │
│  Owns: session registry, output buffers, profiles, SCP.           │
│  14 routes + catch-all 404.                                       │
└───────────────────────────────────────────────────────────────────┘
          │ injected capability object (spawnPty, loadProfiles, …)
          ▼
┌─ Electron main: node-pty · serialport · profile store ────────────┐
└───────────────────────────────────────────────────────────────────┘
```

**Why split at all?** The MCP client wants to spawn and own a process over
stdio. The terminal sessions live in a long-running GUI app the client did not
start and must not own. The bridge is the seam: the stdio server is disposable
and stateless, while all state stays in the app.

> **Note on "transport".** Both descriptions you may have seen are half-right.
> AI clients speak **stdio** to `server.js`; `server.js` speaks **HTTP** to the
> bridge. Neither hop is "MCP over HTTP".

**The server is deliberately thin.** It translates a tool call into one HTTP
request and formats the reply as text. It holds no session state and caches
nothing — not even the auth token, which it re-reads per request, so rotating
the token takes effect without restarting the client.

Transport is `StdioServerTransport`. **stdout is reserved for JSON-RPC**; all
logging goes to stderr (`[prateek-term MCP] ready`). It registers only
`ListTools` and `CallTool` — no resources, no prompts, no notifications.

The bridge port is `29419` by default, overridable per client via the
`PRATEEK_TERM_PORT` environment variable; the app's own setting is `mcpPort`.

---

## 3. What it exposes

### 3.1 Tools

Fourteen, in four groups.

#### Discovery

| Tool | Parameters | Notes |
|---|---|---|
| `list_profiles` | — | **Only AI-enabled profiles.** Credentials stripped server-side. Returns guidance text when none are enabled. |
| `list_sessions` | — | Only sessions MCP itself opened — see [§4.4](#44-the-uimcp-ownership-boundary). Reports `pty`, `serial` or `closed`. |
| `list_serial_ports` | — | Serial ports visible to the app. |
| `roll_call` | `profileName` *(optional)* | **Self-check.** Calls every link the other tools need — this server and its version, the token file, the app's bridge (`/health`, no token), the token being accepted, AI-enabled profiles, and optionally one profile's `host:port` from this computer — and reports each as `PRESENT`, `ABSENT` with the exact fix, or `SKIPPED` when it depends on a link that is absent, so one problem never shows up as a cascade. Jump-host and Cloudflare profiles are not probed directly. Run it first when setting up and whenever another tool fails. |

#### Sessions

| Tool | Required | Optional |
|---|---|---|
| `connect` | *(none)* | `profileName`, `protocol` (`local`\|`ssh`\|`serial`), `host`, `port`, `serialPort`, `baudRate` |
| `run_command` | `session_id`, `command` | `timeout_ms` — default 30 000, max 120 000 |
| `send_input` | `session_id`, `data` | — |
| `read_output` | `session_id` | — |
| `get_status` | `session_id` | — |
| `disconnect` | `session_id` | — |

`connect` has no *required* parameter, but **omitting both `profileName` and
`protocol` is a 400**, not a local shell. That was a real bug: a missing
`profileName` used to silently yield a local login shell presented as a
successful connection to the device. A saved serial profile opens the port it
names rather than falling back to a shell, and a protocol with no launcher is
an error instead of a silent localisation.

Inline connections accept `protocol`, `host`, `username` and `port` only —
**no credentials.** Anything needing a password or key must use a profile.

After an SSH connect the bridge runs a `hostname` probe to confirm it actually
landed remotely. Three outcomes: the hostname is returned; or a `warning` says
it could not be verified; or — if the remote hostname matches this machine —
the connect **fails**, because landing locally while believing you are on the
device is the dangerous case. The probe reports a warning rather than
presenting whatever text happened to land on the PTY, which previously produced
hosts like `prateek@127.0.0.1's password:`.

`run_command` wraps the command with a random completion marker
(`MTERM_DONE_<hex>`) and parses the exit code out of the PTY stream. If the
command is still waiting when the timeout expires **and** the tail looks like an
interactive prompt, it returns `200` with `status: "waiting_for_input"` and the
prompt text rather than a timeout — so a `sudo` password request is actionable
via `send_input` instead of being an error.

`read_output` is **destructive**: it drains the buffer. Two reads in a row give
you the output once.

`get_status` reports `idle`, `running_command`, `waiting_for_input`, `busy`, or
`disconnected`.

#### File transfer

| Tool | Required | Optional |
|---|---|---|
| `upload_file` | `profileName`, `localPath`, `remotePath` | `timeout_ms` — default 120 000, max 300 000 |
| `download_file` | `profileName`, `remotePath`, `localPath` | `timeout_ms` |

Note the **parameter order differs** between the two — both read
source-then-destination, which puts `remotePath` first for a download.

These do not use a session. They run their own `scp`, built from the profile's
credentials, with the same SSH flags as a terminal connection (including
jump-host and Cloudflare Access proxying).

Success is judged **solely on scp's exit code**. It used to be judged by
grepping the output text, which meant a Raspberry Pi whose locale was not
generated — greeting every connection with `setlocale: … No such file or
directory` — failed every upload while transferring the file perfectly. A
download additionally requires the file to exist afterwards, since exiting 0
without producing it would be a lie worth catching.

When a transfer does fail, the bridge's own output is surfaced to the client
rather than a bare status line, so you see scp's actual message.

#### Profile management

| Tool | Required | Optional |
|---|---|---|
| `add_profile` | `name` | `protocol`, `host`, `port`, `username`, `authType`, `password`, `pemFile`, `tags`, `aiEnabled` |
| `remove_profile` | `name` | `force` |

`add_profile` defaults `aiEnabled` to **false** — a profile an assistant creates
is not reachable by that assistant until someone turns it on.

**Tags do not grant access.** Only the per-profile AI toggle does. The tool
descriptions say so explicitly, because it is a natural wrong assumption.

### 3.2 Bridge HTTP routes

An internal contract, not a public API — but this is what you see when
debugging with `curl`.

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/health` | **The only unauthenticated route.** Returns `{ok, version}`. |
| `GET` | `/profiles` | AI-enabled profiles, credentials stripped |
| `POST` | `/profiles` | Create a profile |
| `DELETE` | `/profiles/:name` | Remove a profile (`force` kills its sessions) |
| `GET` | `/sessions` | MCP-owned sessions as `{id, type}` |
| `POST` | `/sessions` | Open a session → `201 {id, …}` |
| `DELETE` | `/sessions/:id` | Close a session |
| `POST` | `/sessions/:id/run` | Run a command, await its exit code |
| `POST` | `/sessions/:id/input` | Write raw bytes to the PTY |
| `GET` | `/sessions/:id/output` | Drain the output buffer |
| `GET` | `/sessions/:id/status` | Session state |
| `POST` | `/upload` | SCP local → remote |
| `POST` | `/download` | SCP remote → local |
| `GET` | `/serial-ports` | Enumerate serial ports |

Anything else is `404 {error:'Not found'}`. Routing is hand-rolled: the query
string is discarded entirely, one trailing slash is stripped, and parameterised
routes require an exact segment count.

### 3.3 Limits

| Constant | Value | Applies to |
|---|---|---|
| `MAX_BODY_SIZE` | 1 MB | Any request body; exceeding it destroys the socket |
| `OUTPUT_BUF_MAX` | 64 KB | Per-session ring buffer — **older output is discarded** |
| `CLOSED_GRACE_MS` | 5 min | How long a dead session's buffer survives |
| run_command timeout | 30 s default, 120 s max | `POST /sessions/:id/run` |
| SCP timeout | 120 s default, 300 s max | `/upload`, `/download` |
| Prompt wait | 15 s | After spawning an SSH/local PTY |
| Hostname probe | 5 s | Post-connect verification |

**There is no rate limiting.** The bridge is loopback-only and authenticated;
the body cap, the ring buffer and the per-operation timeouts are the only
throttles.

A long-running command is fine — `run_command` returns `waiting_for_input` or a
timeout and the session stays open. A *chatty* one is not: output beyond 64 KB
between reads is gone.

---

## 4. Security model

### 4.1 Network exposure

The listener binds **127.0.0.1 only**. It is not reachable from the network.

**Caveat:** on a port conflict the bridge logs the error and stays silently
down — no retry, no fallback port. If MCP is enabled and nothing works, check
the debug log for `server error:` first.

### 4.2 Authentication

A 32-byte random hex token, generated on first start and reused across
restarts, written mode `0600` into a directory created `0700`:

| Platform | Path |
|---|---|
| macOS | `~/Library/Application Support/prateek-term/mcp-token` |
| Windows | `%APPDATA%\prateek-term\mcp-token` |
| Linux / other | `$XDG_CONFIG_HOME/prateek-term/mcp-token` → `~/.config/prateek-term/mcp-token` |

A legacy token at `~/.prateek-term.mcp-token` is migrated on first run.

Every route except `GET /health` requires `Authorization: Bearer <token>`,
checked before any handler runs.

**Caveat:** the comparison is a plain `!==`, not constant-time. On a
loopback-only socket that is low severity, but it is real.

### 4.3 Which devices AI may touch

Per-profile, via `aiEnabled`. There is no global "allow AI" switch.

- `GET /profiles` returns only `aiEnabled` profiles, stripping `password`,
  `pemFile` and `pemText` before serialising.
- `POST /sessions` re-checks the flag inline.
- `resolveAiProfile()` enforces it for transfers, with three distinct answers:
  `404` unknown name, `403` not AI-enabled, `400` not an SSH profile.

A profile the user has not enabled is indistinguishable from one that does not
exist, apart from the status code.

**Caveat:** `POST /profiles` returns the created profile **including**
`password` and `pemFile`, unlike `GET /profiles` which strips them. An
assistant that creates a profile sees back the credential it just supplied — it
learns nothing new, but the secret lands in the transcript.

### 4.4 The UI/MCP ownership boundary

**Sessions you opened in the app are invisible to MCP.** This is structural
rather than a check: the `outputBuffers` map is the registry, `ensureBuf()` is
called only for sessions the bridge itself creates, and every `/sessions/:id/*`
route 404s for an id that is not a key in it. `GET /sessions` enumerates
`outputBuffers`, not the live terminal map. Output from a session the bridge
does not own is never even buffered.

An assistant must open its own session. It cannot attach to yours, read your
scrollback, or type into your shell.

**Caveat — the one exception.** `DELETE /profiles/:name` with `force: true`
scans *all* terminals by profile name and kills every match, including sessions
the UI opened. Without `force` the same route refuses with `409` and lists the
active session ids — which also reveals that UI-owned sessions exist. This is
the only place the boundary is crossed.

### 4.5 Filesystem confinement

`upload_file` and `download_file` may only touch paths under:

- the user's home directory,
- `os.tmpdir()`,
- `/tmp` — non-Windows only, because on Windows `path.resolve('/tmp')` is
  `C:\tmp`, which any user can create.

Each root is recorded both resolved and realpath'd, because on macOS `/tmp` is a
symlink to `/private/tmp` while `os.tmpdir()` lives under `/var/folders`.

Two guards, in order:

1. **Any `..` segment is rejected outright**, before resolution. `path.resolve`
   collapses `link/..` *lexically*, while scp follows the real symlink — so a
   symlink inside an allowed root followed by `..` would be judged on a path
   that never existed.
2. The resolved real path must equal an allowed root or start with
   `root + path.sep`. A bare `startsWith` was a bug: it also accepted a sibling
   directory whose name merely shared the prefix.

Destinations that do not exist yet are resolved by walking to the deepest
existing ancestor, so a symlink cannot escape even for a file about to be
created.

### 4.6 What is deliberately not restricted

`run_command` writes arbitrary client-supplied text into a PTY. There is no
allowlist and no sanitisation, by design — it is a terminal, and the trust
boundary is the `aiEnabled` toggle, not a command filter. If an assistant may
use a profile at all, it may run anything the remote account can run.

**Treat enabling AI access on a profile as equivalent to handing over a shell
on that device.**

---

## 5. Deployment

### 5.1 The asar constraint

In a packaged build the app's code lives inside `app.asar`. An external Node
process **cannot load `node_modules` from inside an asar**, and the MCP server
is launched by the AI client, not by the app.

So the app keeps a physical copy outside the archive:

```
~/.prateek-term/mcp/
├── server.js            ← copied from app.asar.unpacked/src/mcp/server.js
├── package.json         ← written only if absent; one dependency
└── node_modules/        ← npm install --omit=dev, 60s timeout
```

`src/mcp/**` is listed under `asarUnpack` in `package.json`, which is what makes
the copy source exist.

In development there is no copy — the server runs straight from
`<appPath>/src/mcp/server.js`.

### 5.2 Registration

Settings → AI / MCP → **Register** (the `mcp:register` IPC) does all of this:

1. Copies `server.js` into `~/.prateek-term/mcp/`.
2. Writes `package.json` if missing, and runs `npm install --omit=dev` **only
   when `node_modules/@modelcontextprotocol` is absent**. Electron's packaged
   `PATH` is extended first, because it usually lacks Homebrew and npm-global.
3. Registers two clients:

| Client | How |
|---|---|
| **Claude Code** | Shells out: `claude mcp add --scope user --transport stdio prateek-term`. The CLI owns the config; the app writes no file. |
| **Claude Desktop** | Read-modify-write of its JSON config, setting `mcpServers['prateek-term'] = {command: <node>, args: [<serverPath>]}`. |

Claude Desktop's config path:

| Platform | Path |
|---|---|
| macOS | `~/Library/Application Support/Claude/claude_desktop_config.json` |
| Windows | `%APPDATA%\Claude\claude_desktop_config.json` |
| Linux | `$XDG_CONFIG_HOME/Claude/claude_desktop_config.json` |

Both `node` and `claude` are resolved from `PATH` with per-OS fallbacks
(`/opt/homebrew/bin`, `/usr/local/bin`, `/usr/bin`, `~/.npm-global/bin`,
`~/.local/bin`; `%ProgramFiles%\nodejs` and `%APPDATA%\npm` on Windows).

A missing prerequisite is **reported, not fatal** — no `claude` CLI still lets
Claude Desktop registration proceed.

For any other MCP client, Settings exposes the `{command, args}` pair for manual
copy-paste (`mcp:get-config`), which performs no deployment.

### 5.3 The deployed copy, and how it stays current

An external Node cannot run a script from inside `app.asar`, so a packaged build
keeps a **copy** of the server at `~/.prateek-term/mcp/server.js` and registered
clients launch that. Two processes own two different lifetimes here, and mixing
them up is what made upgrades silently ineffective:

| | Owner | Refreshed by |
|---|---|---|
| `~/.prateek-term/mcp/server.js` (the file) | Prateek-Term | The app, **at every launch** (below), and the Register button |
| The running `node server.js` process | The **AI client** (Claude Desktop, Claude Code, Antigravity…) | Only the client respawning it |

Quitting and relaunching the app never touches a running server. Seven server
processes from three clients, the oldest two days old, were observed running
against an app that had been restarted twice in between.

**The server has a version.** It is a content hash — the first 12 hex characters of
the SHA-256 of `server.js` — computed once at load, so it names the code that is
actually running. It is reported as `serverInfo.version` in the MCP `initialize`
reply (it used to be a hardcoded `1.0.0`) and printed at startup:

```
[prateek-term MCP] ready (version 3f9a1c0b27de)
```

A hash rather than a number because there is nothing to remember to bump and it
changes exactly when the code does. The app's own semver cannot serve: it did not
move across three separate server fixes in a single day.

**The app compares and refreshes at launch** (`src/main/mcp-deploy.js`, called from
`main.js` before the bridge starts). Packaged builds only — dev runs `server.js`
straight from the tree:

| Situation | Result |
|---|---|
| Deployed copy differs from the bundled one | Replaced, **atomically** (temp file, then rename) |
| Versions match | Untouched — a launch that changes nothing does not move the mtime |
| No deployed copy | Skipped. Creating one is the Register button's job; launching the app is not consent to register |
| Anything throws | Logged as `failed`, never fatal to launch |

The outcome is one line in `debug.log`:

```
[MCP] server copy: {"action":"refreshed","from":"a1b2c3d4e5f6","to":"3f9a1c0b27de"}
```

(`action` is `refreshed`, `current`, `skipped` or `failed`.) Because versions are
hashes they have no order, so launching an *older* build over a newer deployed copy
replaces it with the older one: the copy tracks the build you are running.

**Seeing which server is in use.** Settings → AI / MCP shows one line under the port:

```
Server: ~/.prateek-term/mcp/server.js · version 3f9a1c0b27de · matches this build
```

It reads `differs from this build (…)` with both versions if the file on disk is not
this build's, `not set up yet` before anyone has registered, and `running from the
source tree` in a dev build. It is shown whether or not the bridge is enabled, because
it describes a file rather than the bridge. The same answer is in `debug.log` at each
launch (`[MCP] server copy:`).

This describes the **file**. A server process that is already running keeps the code it
loaded until its next tool call, so a client can lag the line by one call. To see what a
running process is on, read its `ready (version …)` line on stderr or the
`serverInfo.version` in its `initialize` reply.

**Running servers then step aside.** Each server stats its own file on every tool
call. When the modification time has moved it compares the file's **bytes** with the
ones it started with, and only if they differ does the next call return

> the prateek-term MCP server was updated on disk, so this process is exiting to
> load the new code. Re-run the call.

and the process exits `0`. Four details keep that from costing calls it should not:

- **A touch is not an update.** The Register button re-copies `server.js`
  unconditionally, which moves the mtime and changes no byte. That is ignored.
- **A call in flight is never cut off.** `run_command` can wait 120 s and
  upload/download 300 s. The server steps aside only when no other call is running,
  and the exit itself waits for it to go idle, so an agent polling `get_status`
  cannot take a long command down with it.
- **The reply goes out first**, so the caller learns why instead of seeing a dropped
  connection. `tools/list` keeps working.
- **A file that cannot be read counts as unchanged**, whether it was deleted or is
  mid-replace, so a hiccup cannot wedge a live server.

The intended chain is: **install build → launch app → copy refreshed → running servers
exit on their next call → the client starts the new code.** The last link belongs to the
client, not to Prateek-Term. **Claude Code** was observed to do it: after a deploy
refreshed the file, the next call returned the notice, the call after that succeeded,
and a new server process had started within a minute while the old one was gone.
**Claude Desktop and Antigravity have not been checked.** A client that restarts a
stdio server that exits will pick up the new code by itself; one that does not will
show the server as disconnected until you reconnect or restart it. The notice says so.

**Limits**

- A server that was already running *before* it gained this check cannot step aside.
  Restart its client once; after that the chain above holds.
- The SDK install is guarded by an existence check, so re-registering refreshes
  `server.js` but **never updates `@modelcontextprotocol/sdk`** once present.
- The bridge does not yet check the server's version, so a stale *pairing* (as
  opposed to a stale file) still fails at the point of use rather than at startup.

### 5.4 Bridge lifecycle

Two settings in `settings.json` under Electron's userData directory:

| Key | Default | Effect |
|---|---|---|
| `mcpEnabled` | *(see caveat)* | Whether the bridge starts |
| `mcpPort` | `29419` | Listen port |

The bridge starts at `app.whenReady` via `startBridgeIfEnabled()` and is toggled
live on settings save. There is no `bridge.stop()` on quit — process exit tears
the listener down.

**Caveat — inconsistent default.** With no `settings.json`,
`startBridgeIfEnabled()` reads a missing `mcpEnabled` as **off**
(`if (!settings.mcpEnabled)`), while the startup dependency check reads it as
**on** (`mcpEnabled !== false`). A fresh install can therefore be told it is
missing `node` "for MCP" while the bridge is not running at all.

---

## 6. Troubleshooting

| Symptom | Cause |
|---|---|
| `Cannot connect to Prateek-Term on port 29419` | App not running, MCP disabled in Settings, or the bridge failed to bind — check the debug log for `server error:` |
| `Prateek-Term auth token not found` | The app has never run with MCP enabled. The message lists both paths it tried. |
| `No AI-accessible profiles found` | The per-profile AI toggle is off. Tags do not grant access. |
| Tool behaviour does not match this document | The server process is older than the file on disk — compare its version (`ready (version …)` on stderr, or `serverInfo.version`) with the line under the port in Settings → AI / MCP (or the `[MCP] server copy:` line in `debug.log`), and see [§5.3](#53-the-deployed-copy-and-how-it-stays-current). Re-register. |
| `session_id must be an id returned by connect or list_sessions` | Validated against `/^[A-Za-z0-9_-]+$/` before URL construction, which bars `/` and `.`. The message echoes what arrived, so an absent argument reads as `got undefined` rather than as a missing session. |
| Serial session opens, then every per-session tool says `Session not found` | Fixed. The guard used to require digits, so it rejected serial ids (`serial-mcp-<epoch>`) that `connect` and `list_sessions` had just advertised. If you still see it, the deployed copy is stale — see [§5.3](#53-the-deployed-copy-and-how-it-stays-current). |
| Session opens but commands do nothing | It may not be at a shell prompt. Check `get_status`. |
| Output missing | `read_output` drains the buffer, and it holds only the last 64 KB. |
| Upload "fails" but the file is there | Fixed — success is now the exit code, not the output text. If you still see this, the deployed copy is stale. |

`GET /health` needs no token and is the quickest way to tell whether the bridge
is up:

```bash
curl -s localhost:29419/health
```

---

## 7. Source map

| File | Role |
|---|---|
| `src/mcp/server.js` | Stdio MCP server — the 14 tools (including the `roll_call` self-check), token reading, HTTP client |
| `src/main/http-bridge.js` | HTTP bridge — routes, auth, session registry, SCP, path guards |
| `src/main/mcp-deploy.js` | Server version hash, the launch-time refresh of the deployed copy, and the Settings → AI / MCP summary line |
| `src/main/main.js` | Deployment (`mcp:register`), calling the refresh, bridge lifecycle, PTY spawning |
| `src/main/platform.js` | Per-platform binary and config-file paths |
| `tests/unit/mcp-*.test.js` · `http-bridge.test.js` · `scp-exit-code.test.js` | Coverage for the above |
