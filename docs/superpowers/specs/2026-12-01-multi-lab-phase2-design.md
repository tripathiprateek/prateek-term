# Multi-lab, piece 1: labs and the lab agent (Phase 2)

Status: complete, awaiting approval, 2026-12-01 (builder check done). Branch `feat/web-client`.

## Why

Several labs (sites) behind ONE entry point, `term.prateek.uk` for people and
`mcp.prateek.uk` for AI. Each lab is named by its owner ("Prateek's Lab").
Adding a lab must be easy: no firewall ports and no Cloudflare work at the lab.
It follows the multi-lab plan's decisions:

1. Only hub admins (`ADMIN_EMAILS`) create labs.
2. Cloudflare proves who someone is; hub membership decides what they can do.
3. Device passwords and profiles are stored only in the lab that owns them.

This is piece 1 of 4. The later pieces, each with its own short design, are:
watch and stop AI sessions; access setup (MCP install and service tokens);
other people's MCPs as labs.

## Goals

- A **lab agent** that runs at a lab and keeps one outbound connection to the
  hub. Through it, the hub serves that lab's devices to the web page and to the
  MCP.
- The **hub** (today's Pi server) keeps a registry of labs. Each lab has a name,
  an owner, its members, and online status.
- **Web UI:**
  - a lab switcher in the sidebar;
  - Settings → Labs for hub admins (add, rename, rotate key, remove; see the
    install command);
  - the existing Settings → Lab tab, working on the selected lab.
- **MCP:** one endpoint covering every lab you belong to. `list_profiles` is
  grouped by lab, and `connect`, `reserve_device` and `release_device` take a
  `lab`.
- The Pi's own devices stay "Prateek's Lab" with no relay. Existing members,
  profiles and reservations keep working, and nothing is migrated by hand.

## Non-goals (this piece)

- AI session watch/stop, MCP access setup, outside MCPs (pieces 2 to 4).
- Desktop (Electron) app showing remote labs (Phase 4).
- Moving a device from one lab to another.
- Cloudflare rule loosening (the user does it, after member checks are tested).

## Anti-goals: a failure even if it "works"

- A lab could read or affect another lab's terminals, profiles or people.
- A device password is written to disk anywhere but its own lab.
- Adding a lab needs a Cloudflare change, an open inbound port, or a git clone
  of this repo.
- A lab going offline breaks the page or the MCP for the other labs.

## Approaches considered

- **A: the hub relays to outbound lab agents (chosen).** One address. Passwords
  stay in each lab. Adding a lab is one command at the lab. Cost: the relay
  layer.
- **B: each lab is a full server with its own hostname; the hub only links
  out.** Every lab owner has to set up Cloudflare, and the single entry point is
  lost. Rejected.
- **C: labs join a private network (Tailscale or WireGuard).** Network setup at
  every lab and another system to look after. Rejected.
- **Agent auth, A1 (chosen):** `labs.prateek.uk` gets a Cloudflare Access
  *bypass*, and each agent proves itself with its own lab key.
- **Agent auth, A2:** a Cloudflare service token per lab. Rejected: each new
  lab would need a Cloudflare dashboard step.

## Design

### Pieces and where they run

```
browser ─wss─▶ term.prateek.uk ┐                 ┌─ local lab (in-process): today's rpc + agent
AI ─https─▶ mcp.prateek.uk ────┤  HUB (the Pi)   ├─ lab link ◀═wss═ lab agent @ lab B (rpc + agent)
lab agents ─wss─▶ labs.prateek.uk ┘ (Access bypass) └─ lab link ◀═wss═ lab agent @ lab C
```

- The **hub** handles sign-in (unchanged), the lab registry, members per lab,
  hub-level settings, and routing.
- A **lab** (local or remote) has profiles with their passwords, terminals
  (PTYs), serial ports, reservations, and the per-device MCP work. Today that is
  `rpc.js`, `agent.js`, `reservations.js`, `serial.js` and the profile store.
- **One interface over both kinds of lab** (`LabLink`). The hub calls it the
  same way for the local lab and for remote ones:
  - `call(conn, channel, args, as)`
  - `close(conn)`
  - `agentCall(as, tool, args)`
  - `dropPerson(email)`
  - an event stream back

  The local lab implements it in-process over today's `createRpc` and
  `createAgent`. A remote lab implements it over the agent's WebSocket.

### The lab agent

- It is a new entry point, `src/web/lab-agent.js`. It runs `createRpc`,
  `createAgent`, `createReservations`, `createSerial` and the shared profile
  store, with no HTTP server and no Cloudflare code.
- Config (environment):
  - `HUB_URL` (default `wss://labs.prateek.uk`)
  - `LAB_KEY`
  - `DATA_DIR`
- It connects out with `Authorization: Bearer <LAB_KEY>`. On a drop it
  reconnects with backoff (1 s doubling to 60 s, with jitter).
- **It trusts the hub** to say who is calling. Each forwarded call carries
  `as: {email, admin, localShell}`, and the lab uses `as.admin` wherever it
  uses `members.isAdmin` today (reservations). The lab does no member checks of
  its own. `localShell` is the person's own "Allow local terminals" setting,
  which the hub forwards because settings live at the hub.
- **Runs as** a dedicated unprivileged system user, `prateek-lab`, which the
  installer creates. It is in `dialout` for serial ports and has its own
  `~/.ssh/known_hosts`. Never root. *(my call)*
- **Versions and upgrades:** `hello {protocol, agentVersion}`.
  - `protocol` is an integer, 1 for now. The hub refuses a lab whose protocol
    it doesn't speak and shows "agent too old/new" on that lab's row.
  - `agentVersion` is only shown in the UI.
  - Upgrade by re-running `install.sh --upgrade` at the lab. It reuses the key
    already saved in the drop-in, so no key rotation is needed.
  - No self-update in this piece. *(my call: add it when there are enough labs
    for manual upgrades to hurt)*
- **Install:** the hub serves a tarball of the agent and its source files (no
  secrets) at `https://labs.prateek.uk/agent.tgz`, behind the same Bearer key,
  plus an `install.sh`.
  - The installer unpacks, runs `npm install` (node-pty ships prebuilds), and
    writes a systemd unit with `LAB_KEY` in a root-only drop-in (mode 0600).
  - It needs Node 18+ and Linux with systemd. Packaging follows
    `src/web/client/package.sh` / `install.sh`.
  - The admin copies **one install command** from the UI, and the key is part
    of it.

### The hub ↔ lab wire protocol

JSON text frames on one WebSocket. The maximum frame is 1 MiB, as the browser
socket has today.

**Hub → lab**
- `{t:'call', id, conn, ch, args, as}`: `conn` is the hub's connection id.
- `{t:'close', conn}`
- `{t:'agent', id, tool, args, as}`
- `{t:'drop', email}`
- `{t:'ping'}`

**Lab → hub**
- `{t:'reply', id, ok, value|error}`
- `{t:'event', conn|null, ch, payload}`: `null` means broadcast to everyone
  viewing this lab.
- `{t:'hello', protocol, agentVersion}`
- `{t:'pong'}`

**Rules the hub enforces on what a lab sends**
- An addressed event (`conn` set) is delivered only if that connection has a
  terminal or serial session open on *this* lab.
- A lab-wide event (`conn: null`) goes only to pages that have this lab
  selected.
- A lab may send replies only for ids the hub sent *it*.
- Switching labs on a page does not end its sessions on the old lab.
- Anything else is dropped and logged, so a misbehaving lab cannot reach
  another lab's pages.

**Timeouts and liveness**
- A call with no reply in 30 s fails with "Lab X did not answer".
- `agent` calls use the tool's own timeout + 10 s.
- The hub pings every 20 s. Two missed pongs mark the lab offline and close the
  socket.

### Ids across labs

- Each lab numbers its PTYs from 1, so ids would collide on one page.
- The hub hands out page-wide PTY ids and keeps the map `hubId ↔ (lab, labId)`
  for each connection. It rewrites ids in both directions:
  - `terminal:*` args;
  - `terminal:data` / `terminal:exit` events;
  - serial ids the same way.
- MCP session ids are shown to the AI as `<labId>:<sessionId>` and split by the
  hub.

### Lab keys and the registry (hub)

**`DATA_DIR/shared/labs.json`** (0600, atomic write, the same style as
`members.js`):

```
{ "labs": { "<labId>": { "name", "owner", "keyHash", "createdBy", "createdAt", "lastSeen" } } }
```

- `labId` is 8 random base32 characters, stable, and appears in URLs and MCP
  session ids.
- The lab key is 32 random bytes, base64url. It is shown **once**, inside the
  install command. Only `sha256(key)` is stored, and it is checked with
  `timingSafeEqual`.
- **Rotate key** makes a new key, cancels the old one, and drops that lab's
  socket.
- **Remove lab** deletes the entry and its members file, and drops the socket.
  It deletes nothing at the lab; the owner uninstalls there.
- **Failed agent auth:** after 10 failures a minute from one IP, refuse for 5
  minutes.
- **The local lab** has the fixed id `local`, is not in `labs.json`, and keeps
  today's files:
  - `shared/lab.json` (name)
  - `shared/members.json`
  - `shared/connection-profiles.json`
  - `shared/reservations.json`

**Members per lab:** each remote lab has `DATA_DIR/shared/labs/<labId>/members.json`.
- It uses the existing `createMembers` unchanged.
- Hub admins are admins of every lab.
- The owner named at creation is added as that lab's admin.
- Removing someone from a lab sends `{t:'drop', email}` to that lab only.

**Getting into a lab: invite only** (the user's decision, 2026-12-01)
- A lab admin adds people by email (`members:add` on the selected lab). Nobody
  sees a lab they are not in: `labs:list` returns only your labs, or all of
  them for hub admins.
- `members:request` stays as it is, local lab only, for someone who reached the
  page and is in no lab yet.
- **Entry gate:** the page's access check (`checkLabAccess`) passes if you are
  a member of *any* lab.
  - The first lab opened is the one saved in your settings, else the local lab
    if you're in it, else your first lab by name.
  - In no lab at all: today's "not in a lab yet" screen, with Request access
    going to the local lab.

### Which channels go where

**Hub:**
- `renderer:ready`
- `settings:*`, `session:*`
- `members:*` and `lab:info` / `lab:rename`, for the page's *selected* lab
- the new `labs:*`

**Selected lab:**
- `profiles:*`, `terminal:*`, `connection:connect`, `serial:*`,
  `reservations:*`
- `terminal:*` for an existing PTY goes to the lab that owns that PTY,
  whichever lab is selected.

**Rules**
- A call routed to a lab first checks that the person is a member of it.
  Otherwise it is refused with today's "You're not a member of …" message.
- An unknown channel answers `null`, as today.

**Local terminals** ("local" protocol, a shell on the lab machine):
- On the local lab, this keeps today's per-person setting.
- On a remote lab it is **off** unless the lab machine's owner turns it on at
  the lab: `LAB_LOCAL_SHELL=on` in the agent's systemd drop-in, set by
  `install.sh --allow-local-shell`.
  - The hub cannot change this, not even a hub admin. The lab enforces it, so
    the owner's consent is real.
  - When it is on, the person's own setting (`as.localShell`) still has to
    allow it.
  - *My call: a shell on someone else's machine is the machine owner's choice,
    not the hub's.*

### New hub channels (`labs:*`)

| Channel | Who | Returns or does |
|---|---|---|
| `labs:list` | signed-in | Labs you belong to: `{id, name, online, lastSeen, admin}`. Hub admins see every lab. |
| `labs:select` `{id}` | member of that lab | Sets this connection's selected lab and returns `{id, name}`. Profiles then come from that lab. |
| `labs:create` `{name, owner}` | hub admin | Returns `{id, installCommand}`. The key is shown once and never stored in plain text. |
| `labs:rotate-key` `{id}` | hub admin | Returns `{installCommand}` |
| `labs:remove` `{id}` | hub admin | Removes the lab. |
| `labs:changed` (event) | everyone | When a lab is added, renamed, removed, or goes online or offline. |

`labs:rename` is not needed: `lab:rename` on the selected lab already covers it.
Renaming a remote lab only changes the hub registry.

### Web UI

**Sidebar lab switcher**
- The lab title becomes a dropdown: your labs, each with an online dot.
- Choosing a lab calls `labs:select`, then reloads the profile list and the
  Lab settings tab.
- Open tabs stay open. Each tab title is prefixed with its lab name when you
  belong to more than one lab.
- The selected lab is remembered per person in hub `settings`.
- With one lab, it looks like today.

**Settings → Labs** (hub admins only, new tab, in `members-ui.js` or a new
`labs-ui.js`)
- A table: name, owner, status, last seen, agent version.
- **Add lab** takes name + owner email and shows the install command once, with
  a Copy button and the warning "this is the only time the key is shown".
- **Rotate key** and **Remove** each ask for confirmation.

**Settings → Lab** (existing): name and members of the *selected* lab.

**Offline lab:** the switcher and the profile area say "Lab offline since …".
No device list is shown, because the hub keeps no copy of a lab's profiles.
Connecting gives a clear error, and other labs are unaffected. *(my call:
keeps decision 3 strict)*

```
┌ Prateek's Lab ▾ ┐        Settings → Labs
│ ● Prateek's Lab │        Name           Owner        Status          Agent
│ ● Bob's Bench   │        Prateek's Lab  (this hub)   ● online        —
│ ○ Delhi Rack    │        Bob's Bench    bob@…        ● online        0.1.0
└─────────────────┘        Delhi Rack     ana@…        ○ offline 2h    0.1.0
                           [ Add lab ]
```

### MCP (mcp.prateek.uk)

The hub's agent becomes a router over the `LabLink`s. Tools are unchanged
except:

- **`list_profiles`:** one section per lab you belong to ("Lab: name (online)"),
  plus a line for each offline lab.
- **`connect`, `reserve_device`, `release_device`:** `lab` is required only
  when the profile name exists in more than one of your labs. Otherwise the hub
  finds the lab. An unknown lab is refused with the list of your labs.
- **Sessions:** ids are `<labId>:<n>`; `list_sessions` covers all labs. The
  `MAX_SESSIONS` limit counts per person across all labs.
- **`roll_call`:** lists your labs with online status, member/admin per lab, and
  profile counts.
- **Non-members** of every lab: only `roll_call` works, as today.

## Constraints

- **The Pi:** Node at `/home/pi/node/bin/node`, service `prateek-term-web`, and
  deploy as before. The tests must keep passing (1351 today).
- **The user's own steps:**
  - a Cloudflare Tunnel public hostname `labs.prateek.uk` pointing at a new
    hub port (default `LABS_PORT=8788`);
  - an Access application on it with a **Bypass** policy.

  Until both exist, remote labs can't connect, but the local lab works as
  today.
- **No new npm dependencies.** `ws` is already in the web package.
- **Device passwords in transit:** profile passwords typed into the page pass
  through the hub's memory on their way to the lab (TLS on both legs). They are
  never written to disk at the hub, never logged, and `profiles:load` replies
  come back already stripped by the lab.

## Testing

- **Unit:**
  - lab registry (create, key hash check, rotate, remove, file mode);
  - the protocol guard (a lab can't send to another lab's connection or reply
    to an id it wasn't sent);
  - id mapping;
  - routing of each channel class;
  - MCP routing (ambiguous names, `labId:n` sessions).
- **Integration:** a hub and two lab agents in one test process over real
  WebSockets on 127.0.0.1. Cover connect, run a command, a reservation, removing
  a member, and lab offline/online.
- **Harness:** extend the scratchpad `lab-harness.js` with a second lab agent,
  and check the switcher and Settings → Labs in the browser.
- **Live:** a lab agent on the Mac connected to the Pi hub as "Prateek's Mac
  Lab", once `labs.prateek.uk` exists.

## Left to the builder

- File split, as long as no file passes 800 lines (likely new files
  `labs.js`, `lab-link.js`, `lab-agent.js`, `labs-ui.js`).
- Exact backoff numbers, log wording, tarball contents and packaging steps.
- How tab titles show the lab, within the rule above.

## Calls I made (check these)

- Hub admins are admins of every lab (members and reservations, not local
  shells).
- Remote labs have local terminals off unless the machine's owner turns them
  on at the lab.
- The agent runs as the unprivileged user `prateek-lab`, never root.
- Upgrades are a manual `install.sh --upgrade`, with a protocol number in
  `hello`. No self-update.
- An offline lab shows only "offline since …", with no cached device list.
- A dropped lab connection ends that lab's open terminals, like closing a
  browser tab today; there is no resume.
- The agent tarball is downloaded with the lab key, not public.
- Renaming a remote lab changes only the hub's registry.
