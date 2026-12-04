# Multi-lab Phase 2 (labs + lab agent) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Serve several labs behind the one hub (term.prateek.uk / mcp.prateek.uk).
Each remote lab runs a lab agent that dials out to `labs.prateek.uk`. The Pi's
own devices stay "Prateek's Lab".

**Architecture:**
- A `LabLink` interface hides whether a lab is in-process (the local lab) or
  remote (a WebSocket from a lab agent).
- The hub's browser router (`hub-rpc.js`) and MCP router (`hub-agent.js`) call
  labs only through that interface. They own membership, the selected lab, and
  id mapping.
- A lab agent runs today's `createRpc` + `createAgent` behind the wire
  protocol and trusts the hub's `as`.

**Tech Stack:** Node 18+, `ws` (already a dependency), node-pty, jest 29
(`tests/run.js`), plain browser JS in the renderer.

**Spec:** `docs/superpowers/specs/2026-12-01-multi-lab-phase2-design.md`. Read it
first. This plan only adds decisions the spec leaves open.

## Global Constraints

- **Never `git add` or `git commit`** unless the user asks; this is the user's
  standing rule. Each task ends with a full test run instead of a commit.
- No new npm dependencies.
- Files ≤ 800 lines, functions < 50 lines.
- Every new module gets a header comment in the style of `members.js` (what it
  is and its rules).
- **Data files:** mode 0600, written atomically (tmp + rename), exactly as
  `members.js` does.
- **Lab key:** 32 random bytes, base64url, shown once. Store only
  `sha256(key)` hex, and compare with `crypto.timingSafeEqual`.
- **`labId`:** 8 characters from `abcdefghijklmnopqrstuvwxyz234567`, random.
  The local lab's id is the literal `local`.
- **Wire:** JSON text frames, max 1 MiB. `protocol` is `1`.
- **Timeouts and liveness:** call timeout 30 000 ms. `agent` calls use the
  tool's timeout + 10 000 ms. Ping every 20 000 ms; two missed pongs mean
  offline.
- **Agent auth rate limit:** 10 failures per minute per IP, then refuse for
  5 minutes.
- **Agent reconnect backoff:** 1 s doubling to 60 s, ±20% jitter.
- **Ports and environment:**
  - `LABS_PORT` defaults to `8788`.
  - The agent reads `HUB_URL` (default `wss://labs.prateek.uk`), `LAB_KEY`,
    `DATA_DIR` and `LAB_LOCAL_SHELL` (`on` or anything else).
- **Install:** the service user is `prateek-lab`, in group `dialout`. Never
  root.
- **Existing behaviour:** the existing 1351 tests stay green. Existing
  single-lab files on the Pi are read unchanged.
- **No secrets anywhere visible:** no device password, lab key or key hash in
  logs, replies, events or error messages.

## Review Focus

1. **A lab drops mid-call.** Pending calls fail at once with "Lab <name> went
   offline" (not after 30 s), and the page gets `terminal:exit` for that lab's
   terminals. Test: Task 4.
2. **The same lab reconnects while its old socket is still open.** The new
   socket replaces the old one, the old one's pending calls fail, and there is
   no duplicate "online" state. Test: Task 5.
3. **A browser sends a terminal or serial id it doesn't own,** or an unmapped
   number. The call returns `false` and nothing is forwarded to any lab. Test:
   Task 6.
4. **An MCP `connect` names a profile that exists in two of your labs, without
   `lab`.** Error: `Profile "X" is in more than one lab: A, B. Give lab.` Test:
   Task 7.
5. **A lab is removed, or its key rotated, while pages have it selected.**
   Those pages get `labs:changed`, their terminals on it end, and the next call
   to it fails with "No lab …". Test: Tasks 5 and 6.

---

## File map

| File | Status | Responsibility |
|---|---|---|
| `src/web/rpc.js` | modify | add `localShell(c)` option |
| `src/web/agent.js` | modify | add `localShell(email)`, `idPrefix`, and internal calls `__profile_names` / `__session_count` |
| `src/web/labs.js` | create | lab registry (`labs.json`), keys, members per lab |
| `src/web/lab-link.js` | create | `LabLink`: `createLocalLink`, `createRemoteLink`, frame guard |
| `src/web/lab-endpoint.js` | create | the `labs.prateek.uk` server: agent auth, rate limit, online status, `agent.tgz` / `install.sh` |
| `src/web/lab-agent.js` | create | the lab agent entry point (runs at a lab) |
| `src/web/hub-rpc.js` | create | browser router: selected lab, membership, id mapping, `labs:*`, `members:*`, `lab:*` |
| `src/web/hub-agent.js` | create | MCP router over links |
| `src/web/server.js` | modify | wiring |
| `src/web/lab-agent/package.sh`, `install.sh`, `prateek-lab.service` | create | packaging and install |
| `src/web/public/web-preload.js` | modify | `labs*` API |
| `src/renderer/js/labs-ui.js` | create | sidebar switcher, Settings → Labs, offline state |
| `src/renderer/js/members-ui.js` | modify | the gate uses "member of any lab" |
| `src/renderer/index.html`, `css/style.css`, `js/app.js` | modify | script tag, Labs nav and panel, tab title prefix hook |
| `CHANGELOG.md` | modify | an entry |

---

### Task 1: Seams in rpc.js and agent.js

**Files:**
- Modify: `src/web/rpc.js` (`createRpc` deps; the `createLocal` check)
- Modify: `src/web/agent.js` (`createAgent` deps; `sessionOf`; `connect` text;
  `list_sessions`; `call`)
- Test: `tests/unit/web-rpc.test.js`, `tests/unit/web-agent.test.js`

**Interfaces:**
- Produces:
  - `createRpc({..., localShell?: (c) => boolean})`. The default is
    `(c) => localShellAllowed(store, c.email)`.
  - `createAgent({..., localShell?: (email) => boolean, idPrefix?: string})`.
    `idPrefix` defaults to `''`. Every session id the agent prints is
    `idPrefix + n`. `session_id` input is accepted with or without the prefix.
  - `agent.call(email, '__profile_names')` returns `string[]` (AI-enabled
    profile names).
  - `agent.call(email, '__session_count')` returns `number`.
  - Neither internal call is in `TOOLS`.

- [ ] **Step 1: Write the failing tests**

```js
// web-rpc.test.js
test('a localShell option overrides the per-person setting', async () => {
  const rpc = makeRpc({ localShell: () => false });           // existing helper style
  await expect(rpc.handle(conn('a@x.com'), 'terminal:create', [{}])).rejects.toThrow(/Local terminals are turned off/);
});
// web-agent.test.js
test('idPrefix: ids are printed prefixed and accepted either way', async () => {
  const agent = makeAgent({ idPrefix: 'ab12cd34:' });
  const text = await agent.call('a@x.com', 'connect', { protocol: 'local' });
  expect(text).toMatch(/ID: ab12cd34:\d+/);
  const id = text.match(/ID: (ab12cd34:\d+)/)[1];
  await expect(agent.call('a@x.com', 'get_status', { session_id: id })).resolves.toMatch(/idle|busy|running/);
  await expect(agent.call('a@x.com', 'get_status', { session_id: id.split(':')[1] })).resolves.toBeTruthy();
});
test('internal calls answer data and are not listed as tools', async () => {
  const agent = makeAgent();
  expect(await agent.call('a@x.com', '__profile_names')).toEqual(['NTC-502']);
  expect(await agent.call('a@x.com', '__session_count')).toBe(0);
  expect(agent.tools.map((t) => t.name)).not.toContain('__profile_names');
});
test('localShell option refuses protocol local', async () => {
  const agent = makeAgent({ localShell: () => false });
  await expect(agent.call('a@x.com', 'connect', { protocol: 'local' })).rejects.toThrow(/Local terminals are turned off/);
});
```

- [ ] **Step 2: Run** `node node_modules/jest/bin/jest.js web-rpc web-agent`. Expected:
  the 4 new tests FAIL.
- [ ] **Step 3: Implement.** Wire both options through. The existing
  `localShellAllowed` call sites must use the option. Strip `idPrefix` in
  `sessionOf` before lookup.
- [ ] **Step 4: Run** `node node_modules/jest/bin/jest.js web-rpc web-agent`. Expected:
  PASS, and all earlier tests in those files still PASS.
- [ ] **Step 5: Checkpoint:** `node tests/run.js all` is green. No commit.

---

### Task 2: Lab registry (`labs.js`)

**Files:**
- Create: `src/web/labs.js`
- Test: `tests/unit/web-labs.test.js`

**Interfaces:**
- Consumes: `createMembers(file, {hubAdmins, onRemoved})` from `members.js`,
  unchanged. `createLab` from `lab.js` (for the local lab's name).
- Produces: `createLabs({dataDir, hubAdmins, localLab, localMembers, now = Date.now, onRemovedMember})`. It returns:

| Method | Returns | Notes |
|---|---|---|
| `ids()` | `string[]` | `local` first, then the remote ids |
| `get(id)` | `{id, name, owner, remote, createdBy, createdAt, lastSeen}` or `null` | never includes `keyHash` |
| `members(id)` | a members object | `localMembers` for `local`; for a remote lab, `createMembers(<dataDir>/shared/labs/<id>/members.json, …)`, cached |
| `labsFor(email)` | `{id, name, admin}[]` | labs where `members(id).isMember(email)`; hub admins get all |
| `create(actor, {name, owner})` | `{id, key}` | hub admin only; adds `owner` as admin of the new lab |
| `verifyKey(key)` | `id` or `null` | `timingSafeEqual` against every stored hash |
| `rotateKey(actor, id)` | `{key}` | |
| `remove(actor, id)` | `true` | refuses `local` |
| `rename(actor, id, name)` | the cleaned name | `local` delegates to `localLab.rename`; remote needs a lab admin of that lab; same cleaning rules as `lab.js` (`MAX_NAME` 60) |
| `touch(id)` | — | sets `lastSeen` |

  Errors use the exact text:
  - `Only a hub admin can manage labs.`
  - `No lab with id "<id>".`
  - `Prateek's Lab is this hub; it cannot be removed.` (using the local lab's
    current name)

- [ ] **Step 1: Write the failing tests**

```js
test('create returns a key once; only its hash is stored, file is 0600', () => {
  const { id, key } = labs.create('boss@x.com', { name: "Bob's Bench", owner: 'bob@y.com' });
  expect(id).toMatch(/^[a-z2-7]{8}$/);
  expect(key).toMatch(/^[A-Za-z0-9_-]{43}$/);
  const raw = fs.readFileSync(path.join(dir, 'shared', 'labs.json'), 'utf8');
  expect(raw).not.toContain(key);
  expect(fs.statSync(path.join(dir, 'shared', 'labs.json')).mode & 0o777).toBe(0o600);
  expect(labs.verifyKey(key)).toBe(id);
  expect(labs.verifyKey('nope')).toBe(null);
  expect(labs.get(id)).not.toHaveProperty('keyHash');
});
test('the owner is admin of the new lab; others see only their labs; hub admins see all', () => {
  const { id } = labs.create('boss@x.com', { name: 'B', owner: 'bob@y.com' });
  expect(labs.labsFor('bob@y.com')).toEqual([{ id, name: 'B', admin: true }]);
  expect(labs.labsFor('eve@z.com')).toEqual([]);
  expect(labs.labsFor('boss@x.com').map((l) => l.id)).toEqual(['local', id]);
});
test('only hub admins create, rotate, remove; local cannot be removed', () => {
  expect(() => labs.create('bob@y.com', { name: 'B', owner: 'bob@y.com' })).toThrow('Only a hub admin can manage labs.');
  expect(() => labs.remove('boss@x.com', 'local')).toThrow(/cannot be removed/);
});
test('rotateKey invalidates the old key; remove deletes entry and members file', () => {
  const { id, key } = labs.create('boss@x.com', { name: 'B', owner: 'bob@y.com' });
  const { key: k2 } = labs.rotateKey('boss@x.com', id);
  expect(labs.verifyKey(key)).toBe(null);
  expect(labs.verifyKey(k2)).toBe(id);
  labs.remove('boss@x.com', id);
  expect(labs.get(id)).toBe(null);
  expect(fs.existsSync(path.join(dir, 'shared', 'labs', id))).toBe(false);
});
test('unreadable labs.json fails closed (no labs, error logged), never throws on read', () => { /* write garbage, expect ids() === ['local'] */ });
```

- [ ] **Step 2: Run** `node node_modules/jest/bin/jest.js web-labs`. Expected: FAIL
  (module missing).
- [ ] **Step 3: Implement `createLabs`** in `src/web/labs.js`. Re-read the file
  on each call, like `members.js` does, so edits made outside the hub are
  seen.
- [ ] **Step 4: Run** `node node_modules/jest/bin/jest.js web-labs`. Expected: PASS.
- [ ] **Step 5: Checkpoint:** the full suite is green.

---

### Task 3: Local link and frame guard (`lab-link.js`, part 1)

**Files:**
- Create: `src/web/lab-link.js`
- Test: `tests/unit/web-lab-link.test.js`

**Interfaces:**
- Consumes: `createRpc` and `createAgent` instances (`handle`, `close`,
  `dropPerson`, `call`).
- **The `LabLink` contract** (both kinds):

| Member | Signature / meaning |
|---|---|
| `call` | `call(connId, email, channel, args, as) → Promise<any>` |
| `close` | `close(connId)` |
| `agentCall` | `agentCall(as, tool, args) → Promise<string\|any>`; `as = {email, admin, localShell}` |
| `dropPerson` | `dropPerson(email)` |
| `onEvent` | `onEvent(fn)`, where `fn(connId \| null, ch, payload)` |
| `online` | `online() → boolean` |
| `info` | `info() → {agentVersion \| null}` |

- Produces:
  - `createLocalLink({rpc, agent})`: wraps the in-process lab. Per `connId` it
    keeps `c = {id: connId, email, owner}`, and its `owner.send` calls the
    `onEvent` handlers with `(connId, ch, payload)`. The `rpc` given here is
    built with `broadcast: (ch, p) => emit(null, ch, p)` by the caller (Task 8).
  - `checkLabFrame(frame) → {ok, error?}` validates the shape of lab→hub
    frames (`t` is one of `reply`, `event`, `hello`, `pong`, with the right
    field types).

- [ ] **Step 1: Write the failing tests**

```js
test('local link: calls reach rpc with a stable per-conn c, events come back tagged', async () => { /* fake rpc records c; owner.send('terminal:data',{id:1}) → onEvent('ws-1','terminal:data',{id:1}) */ });
test('local link: close(connId) calls rpc.close with the same c', () => {});
test('checkLabFrame rejects unknown t, non-string ch, oversize-like junk', () => {
  expect(checkLabFrame({ t: 'call' }).ok).toBe(false);            // labs may not send calls
  expect(checkLabFrame({ t: 'event', conn: 5, ch: 'x' }).ok).toBe(false);
  expect(checkLabFrame({ t: 'reply', id: 1, ok: true, value: null }).ok).toBe(true);
});
```

- [ ] **Step 2: Run** `node node_modules/jest/bin/jest.js web-lab-link`. Expected: FAIL.
- [ ] **Step 3: Implement** `createLocalLink` and `checkLabFrame`.
- [ ] **Step 4: Run** the same file. Expected: PASS.
- [ ] **Step 5: Checkpoint:** the full suite is green.

---

### Task 4: Remote link and lab agent runtime (`lab-link.js` part 2, `lab-agent.js`)

**Files:**
- Modify: `src/web/lab-link.js`
- Create: `src/web/lab-agent.js`
- Test: `tests/unit/web-lab-link.test.js` (more cases),
  `tests/unit/web-lab-agent.test.js`

**Interfaces:**
- Produces:
  - `createRemoteLink({ws, lab: {id, name}, log, timeoutMs = 30000, pingMs = 20000})`
    implements `LabLink` over a connected `ws`.
    - Every frame from the lab goes through `checkLabFrame`.
    - A reply id that was never sent is dropped and logged.
    - On `close` or two missed pongs:
      - every pending call rejects with
        `Error('Lab <name> went offline.')`;
      - `online()` becomes false;
      - for every connId that had a terminal or serial id open,
        `onEvent(connId, 'terminal:exit' | 'serial:exit', {id, exitCode: -1})`
        is emitted (using the ids the lab reported).
    - `replace()` closes it as above. Task 5 uses it when the same lab
      reconnects.
  - `startLabRuntime({ws, rpc, agent, env, log})` runs inside the lab agent.
    It maps frames to `rpc.handle` / `rpc.close` / `agent.call` /
    `rpc.dropPerson` + `agent.dropPerson`. It keeps an `asCache:
    Map<email, as>`, updated on every frame, which feeds:
    - `isAdmin(email)` for reservations;
    - `localShell(c)`: `env.LAB_LOCAL_SHELL === 'on' && asCache.get(c.email)?.localShell !== false`.
  - `runLabAgent({hubUrl, key, dataDir, env, WebSocket = require('ws'), log})`
    connects out with `Authorization: Bearer <key>`, sends
    `{t:'hello', protocol: 1, agentVersion}`, reconnects with backoff, and
    builds the rpc/agent/reservations/serial/store set the way
    `server.js main()` does today, with `members: null` and `lab: null`.
  - `lab-agent.js`, when run as main, reads the environment and exits 2 with a
    clear message if `LAB_KEY` is missing.

- [ ] **Step 1: Write the failing tests.** Use a real `ws` server on
  127.0.0.1:0 in-process, and fake PTYs as in `web-rpc.test.js`.

```js
test('round trip: hub call → lab rpc → reply; lab event → onEvent', async () => {});
test('as.admin feeds reservations: a non-admin cannot release someone else', async () => {});
test('LAB_LOCAL_SHELL unset: local terminal refused even if as.localShell is true', async () => {});
test('lab drops mid-call: pending call rejects with "went offline" within 1s, terminal:exit emitted', async () => {});  // Review Focus 1
test('a reply for an id never sent is dropped and logged', async () => {});
test('two missed pongs mark offline (fake timers)', () => {});
test('runLabAgent reconnects with backoff after the hub closes', async () => {});
```

- [ ] **Step 2: Run** `node node_modules/jest/bin/jest.js web-lab-link web-lab-agent`.
  Expected: FAIL.
- [ ] **Step 3: Implement** `createRemoteLink`, `startLabRuntime`,
  `runLabAgent`, and the `lab-agent.js` entry.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Checkpoint:** the full suite is green.

---

### Task 5: The labs endpoint (`lab-endpoint.js`)

**Files:**
- Create: `src/web/lab-endpoint.js`
- Test: `tests/unit/web-lab-endpoint.test.js`

**Interfaces:**
- Consumes: `labs.verifyKey`, `labs.get`, `labs.touch`, `createRemoteLink`.
- Produces:
  `createLabEndpoint({labs, log, tarball: () => Buffer, installScript: () => string, now = Date.now})`
  returns `{server, links: Map<labId, LabLink>, onChange(fn), drop(labId)}`.

  **HTTP** (all require `Authorization: Bearer <valid key>`, otherwise 401 with
  no detail):
  - `GET /agent.tgz` returns the tarball.
  - `GET /install.sh` returns the script.
  - Upgrade `/agent` accepts the WebSocket.

  **Behaviour**
  - It waits up to 10 s for `hello`.
  - Protocol ≠ 1: close with code 4001 and reason `protocol 1 required`, and
    the lab shows "agent too old/new".
  - The same lab connecting again replaces the old link (`replace()`).
  - `drop(labId)` closes the link; Tasks 6 and 8 call it on remove and rotate.
  - `onChange` fires on online/offline. `labs.touch(id)` is called on `hello`
    and on close, so "offline since" is the last time the lab was seen.
  - A failed `hello` (bad protocol) is kept as `info().refused = 'protocol'`,
    so the table can show "agent too old/new".
  - **Rate limit:** 10 failed auths per minute from one IP (from
    `cf-connecting-ip`, else the socket address) means 429 for 5 minutes.

- [ ] **Step 1: Write the failing tests**

```js
test('no or wrong key → 401 on /agent.tgz and on upgrade; body reveals nothing', async () => {});
test('valid key + hello{protocol:1} → links.get(id).online() and onChange fired', async () => {});
test('hello protocol 2 → closed 4001', async () => {});
test('same lab reconnects: old link replaced, its pending call rejects', async () => {});   // Review Focus 2
test('11th bad key in a minute → 429, still 429 after a good key from same IP', async () => {});
test('drop(id) after rotate: socket closed, link offline', async () => {});               // Review Focus 5
```

- [ ] **Step 2: Run** `node node_modules/jest/bin/jest.js web-lab-endpoint`. Expected:
  FAIL.
- [ ] **Step 3: Implement** `createLabEndpoint`.
- [ ] **Step 4: Run** the same file. Expected: PASS.
- [ ] **Step 5: Checkpoint:** the full suite is green.

---

### Task 6: Browser router (`hub-rpc.js`)

**Files:**
- Create: `src/web/hub-rpc.js`
- Test: `tests/unit/web-hub-rpc.test.js`

**Interfaces:**
- Consumes:
  - `labs` (Task 2);
  - `links: Map<labId, LabLink>`, where the local link is always at `local`;
  - `localRpc`, the hub's own `createRpc`, which serves `settings:*`,
    `session:*` and `renderer:ready`;
  - `store`, for the hub settings key `selectedLab`.
- Produces:
  `createHubRpc({labs, links, localRpc, store, log, broadcast})` returns
  `{handle(c, ch, args), close(c), dropPerson(labId, email), labsChanged()}`.

**Routing rules** (spec, "Which channels go where"):
- `renderer:ready`, `settings:*`, `session:*` go to `localRpc`.
- `labs:list`, `labs:select`, `labs:create`, `labs:rotate-key`, `labs:remove`
  are handled here.
- `members:*` use `labs.members(selected)`, with the same handler bodies as
  today's rpc.js. `members:me` returns
  `{...me, labName, labId, anyLab: labs.labsFor(email).length > 0}`.
- `members:request` always goes to `labs.members('local')`; invite only, see
  the spec. `members:me` and `members:request` stay open to non-members, as
  `OPEN` does today.
- `lab:info` and `lab:rename` go to `labs.get` / `labs.rename` for the selected
  lab.
- `profiles:*`, `connection:connect`, `reservations:*`, `serial:list-ports`
  and `terminal:create` go to the selected lab's link, after
  `labs.members(sel).isMember(email)`. Otherwise:
  `You're not a member of <name>. Ask a lab admin to add <email>.`
- `terminal:*` / `serial:*` with an id: look up `(labId, labPtyId)` in this
  conn's map. If it's not found, return `false`; `adopt` returns
  `{success:false, lostOutput:false, authPending:false}`. Nothing is forwarded.
- **Id mapping:** per conn, `nextId` starts at 1. `terminal:create` and
  `serial:connect` replies get a new hub id. Events from a link get the lab id
  swapped for the hub id. An event for an unmapped id or for another conn is
  dropped.
- **`as` for each call:**
  `{email, admin: labs.members(labId).isAdmin(email), localShell: store.loadJSON(email,'settings',{}).webLocalShell !== false}`.
- **Selected lab:**
  - initial: `settings.selectedLab`, if you're a member of it, else `local`
    if you're a member, else the first of `labsFor(email)` by name;
  - `labs:select` saves it.
- **`labs:create`** returns `{id, installCommand}`, where `installCommand` is
  exactly:
  `curl -fsSL -H "Authorization: Bearer <key>" https://labs.prateek.uk/install.sh | sudo LAB_KEY=<key> bash`.
  The host comes from env `LABS_HOST`, default `labs.prateek.uk`.
- **`labs:remove` / `labs:rotate-key`** call `endpoint.drop(id)` (injected as
  `drop`), broadcast `labs:changed`, and every conn that had that lab selected
  is moved to its default lab.
- `close(c)` closes c on every link it used.

- [ ] **Step 1: Write the failing tests.** Use fake links that record calls and
  can emit events.

```js
test('an id from another conn or never issued returns false and reaches no link', async () => {});  // Review Focus 3
test('two labs both return pty 1: page sees distinct ids and input goes to the right lab', async () => {});
test('non-member of the selected lab: profiles:load refused with the lab name', async () => {});
test('labs:list returns only my labs; hub admin sees all', async () => {});
test('labs:create returns installCommand containing the key; labs:list never contains it', async () => {});
test('labs:remove while selected: page gets labs:changed and falls back to local', async () => {}); // Review Focus 5
test('as.admin and as.localShell are filled from members and settings', async () => {});
test('switching labs keeps terminals on the old lab working', async () => {});
```

- [ ] **Step 2: Run** `node node_modules/jest/bin/jest.js web-hub-rpc`. Expected: FAIL.
- [ ] **Step 3: Implement** `createHubRpc`. If the file nears 400 lines, split
  the id map into `src/web/id-map.js`.
- [ ] **Step 4: Run** the same file. Expected: PASS.
- [ ] **Step 5: Checkpoint:** the full suite is green.

---

### Task 7: MCP router (`hub-agent.js`)

**Files:**
- Create: `src/web/hub-agent.js`
- Test: `tests/unit/web-hub-agent.test.js`

**Interfaces:**
- Consumes: `labs`, `links`, and `TOOLS` from `agent.js`.
- Produces: `createHubAgent({labs, links, log})` returns
  `{tools, call(email, name, args), dropPerson(email), closeAll()}`. That is the
  same shape as `createAgent`, so `mcp-http.js` is unchanged.

**Rules**
- **Membership:** your labs = `labs.labsFor(email)`. With none, only
  `roll_call` works. Every other tool gives
  `You're not a member of any lab. Ask a lab admin to add <email>.`
- **The `lab` argument:** matched case-insensitively against the names or ids
  of your labs. An unknown lab gives `No lab named "X". Your labs: A, B`.
- **Profile lookup** (`connect`, `reserve_device`, `release_device` without
  `lab`): ask every online lab for `__profile_names`.
  - One match: use that lab.
  - More than one: `Profile "X" is in more than one lab: A, B. Give lab.`
  - None: `No profile named "X" in your labs. Use list_profiles.`
- **`session_id`** is `<labId>:<n>`, and the prefix picks the link. A bare
  number means `local`.
- **`MAX_SESSIONS`:** before `connect`, sum `__session_count` over your online
  labs. At `MAX_SESSIONS` (10), refuse with the same text as agent.js.
- **`list_profiles`:** for each lab, `Lab: <name> (online)` plus that lab's
  `list_profiles` body without its own "Lab:" line, or
  `Lab: <name> (offline since <ISO>)`.
- **`list_sessions`** concatenates the lab answers.
- **`roll_call`:**
  - `Acting for: <email>`;
  - then per lab: `Lab: <name> — online|offline — admin|member — <n> profiles`;
  - then `Open sessions: <total> of 10`.
- **`as`** is built as in Task 6.

- [ ] **Step 1: Write the failing tests**

```js
test('ambiguous profile without lab → names both labs', async () => {});   // Review Focus 4
test('lab:"bob\'s bench" (case-insensitive) routes there; unknown lab lists my labs', async () => {});
test('session id ab12cd34:3 routes to that lab; bare "3" routes to local', async () => {});
test('offline lab shows "offline since" in list_profiles and its tools fail clearly', async () => {});
test('10 sessions across two labs blocks the 11th', async () => {});
test('member of no lab: roll_call works, list_profiles refused', async () => {});
```

- [ ] **Step 2: Run** `node node_modules/jest/bin/jest.js web-hub-agent`. Expected: FAIL.
- [ ] **Step 3: Implement** `createHubAgent`.
- [ ] **Step 4: Run** the same file. Expected: PASS.
- [ ] **Step 5: Checkpoint:** the full suite is green.

---

### Task 8: Wire the hub (`server.js`) and an end-to-end test

**Files:**
- Modify: `src/web/server.js` (`main`, `startMcp`)
- Test: `tests/unit/web-multi-lab.test.js` (integration)

**Interfaces:**
- Consumes: everything above.

**Wiring in `main()`**
1. The local lab:
   - build `rpc` as today but with `members: null` and `lab: null`, and
     `broadcast` going to the local link's `emit(null, …)`;
   - build the local `createAgent({..., idPrefix: 'local:', members: null, lab: null})`;
   - wrap both with `createLocalLink`.
2. Build `labs = createLabs(...)`, with `localLab` and `localMembers` being
   today's objects.
3. Build `endpoint = createLabEndpoint(...)` on `LABS_PORT` (default 8788) and
   the same `HOST`. `links` is the local link plus `endpoint.links`.
4. Build `hubRpc = createHubRpc({..., localRpc: rpc, drop: endpoint.drop})`.
   The WebSocket `onSocket` handler calls `hubRpc.handle` / `hubRpc.close`
   instead of `rpc`.
5. `startMcp` uses `createHubAgent` instead of `createAgent`.
6. **Leave hooks:**
   - the local `members.onRemoved` calls `hubRpc.dropPerson('local', email)`
     and the agent `dropPerson`;
   - remote labs' members (via `labs`' `onRemovedMember(labId, email)`) call
     `links.get(labId).dropPerson(email)`.
7. `endpoint.onChange` leads to `hubRpc.labsChanged()`, which broadcasts
   `labs:changed`.

- [ ] **Step 1: Write the failing integration test.** One process, a real hub
  on 127.0.0.1:0 with a fake Access identify (copy the pattern from
  `web-server.test.js`), and two `runLabAgent` instances using fake PTY spawn.

```js
test('two labs end to end: list, select, open terminal on each, input routed, remove member drops their terminal', async () => {});
test('MCP: list_profiles shows both labs; connect on lab B; run_command output returns', async () => {});
test('stop lab B agent: page gets labs:changed (offline) and terminal:exit; lab A unaffected', async () => {});
test('existing single-lab data dir still works with no labs.json', async () => {});
```

- [ ] **Step 2: Run** `node node_modules/jest/bin/jest.js web-multi-lab`. Expected: FAIL.
- [ ] **Step 3: Implement** the wiring.
- [ ] **Step 4: Run** `node tests/run.js all`. Expected: PASS, including every
  older `web-*` test. Where an older test asserted the single-lab `rpc` wiring
  directly, update only that assertion, and note it in the task report.
- [ ] **Step 5: Checkpoint:** the full suite is green.

---

### Task 9: Packaging and install (`src/web/lab-agent/`)

**Files:**
- Create: `src/web/lab-agent/package.sh`, `src/web/lab-agent/install.sh`,
  `src/web/lab-agent/prateek-lab.service`
- Modify: `src/web/server.js`. `tarball()` and `installScript()` read the built
  files from `DATA_DIR/lab-agent/` (built by `package.sh`).
- Test: `tests/unit/web-lab-agent-package.test.js`

**Decisions**
- **`package.sh`** makes `agent.tgz` containing:
  - `src/web/{lab-agent,lab-link,rpc,agent,reservations,serial,user-store}.js`;
  - the `src/main/*` files they require;
  - a minimal `package.json` (`ws`, `node-pty`, `serialport`, and
    `@modelcontextprotocol/sdk` only if it is required; check).

  It contains no `.env`, data files or keys. The test lists the tarball and
  asserts that.
- **`install.sh [--upgrade] [--allow-local-shell]`**, run as root:
  - checks Node ≥ 18 and systemd;
  - creates the user `prateek-lab` (system, no login shell, in `dialout`) if
    missing;
  - unpacks to `/opt/prateek-lab`, `npm install --omit=dev`;
  - writes the unit and the drop-in
    `/etc/systemd/system/prateek-lab.service.d/key.conf` (0600, root), with
    `LAB_KEY` and, if the flag is given, `LAB_LOCAL_SHELL=on`;
  - `--upgrade` keeps the existing `key.conf` and needs no `LAB_KEY`;
  - finally `systemctl enable --now prateek-lab`.
- **The unit:** `User=prateek-lab`, `DATA_DIR=/var/lib/prateek-lab`,
  `Restart=always`, `NoNewPrivileges=yes`, `ProtectSystem=strict`,
  `ReadWritePaths=/var/lib/prateek-lab`.

- [ ] **Step 1: Write the failing test.** Run `package.sh` into a temp dir,
  list the tarball, and assert the expected files are present and that none
  match `/\.env|members\.json|labs\.json|key/`. Also check that
  `bash -n install.sh` passes.
- [ ] **Step 2: Run** `node node_modules/jest/bin/jest.js web-lab-agent-package`.
  Expected: FAIL.
- [ ] **Step 3: Write** the three files.
- [ ] **Step 4: Run** the same test. Expected: PASS. Then run `shellcheck` on
  both scripts if it is installed; no errors.
- [ ] **Step 5: Checkpoint:** the full suite is green.

---

### Task 10: Web UI (switcher, Settings → Labs, gate, offline)

**Files:**
- Create: `src/renderer/js/labs-ui.js`
- Modify: `src/web/public/web-preload.js`, `src/renderer/js/members-ui.js`
  (`checkLabAccess`), `src/renderer/index.html`, `src/renderer/css/style.css`,
  `src/renderer/js/app.js` (one call, `initLabsUI()`, from `initLabTitle`; the
  tab title hook)
- Test: `tests/renderer/labs-ui.test.js`; update
  `tests/renderer/members-ui.test.js` if the gate assertion changes.

**Interfaces**
- **The preload adds:**
  - `labsList()`, `labsSelect(id)`, `labsCreate(name, owner)`,
    `labsRotateKey(id)`, `labsRemove(id)`;
  - `onLabsChanged(cb)`.
- **`labs-ui.js`** follows `members-ui.js`'s style: a classic script, pure view
  helpers exported for tests, and `textContent` only, never `innerHTML`.
  - Exports `labSwitcherView(list, selectedId)` →
    `[{id, name, online, selected}]`.
  - Exports `labsTableView(list, nowMs)` →
    `[{id, name, owner, status: 'online' | 'offline 2h' | 'agent too old/new', agent}]`.
  - Defines `initLabsUI()` and `renderLabsSettings()`.
- **The gate:** `checkLabAccess` passes when `me.anyLab`. The no-access screen
  appears only when `!me.anyLab`.
- **The switcher** is the lab title. A click opens a list; picking a lab calls
  `labsSelect` and then:
  - reloads the profiles (the same function `onProfilesChanged` uses);
  - calls `renderLabSettings()`;
  - sets the title.

  With one lab, there's no dropdown arrow.
- **Tab titles:** when `labsList().length > 1`, new tabs are titled
  `<lab name> · <profile name>`.
- **Settings → Labs** (hub admins only):
  - a table, plus an **Add lab** form (name, owner email);
  - the result shows `installCommand` in a read-only field with a Copy button
    and the exact text: `This is the only time the key is shown. Copy it now.`;
  - **Rotate key** confirm text:
    `Rotate the key for <name>? Its agent disconnects until you re-run the new install command.`;
  - **Remove** confirm text:
    `Remove <name>? Its members and open terminals are dropped. Nothing is deleted at the lab.`
- **Offline lab selected:** the profile list area shows
  `<name> is offline since <local time>.` and no profiles.

- [ ] **Step 1: Write the failing tests**

```js
test('labSwitcherView marks the selected lab and online state', () => {});
test('labsTableView shows "offline 2h" and "agent too old/new"', () => {});
test('labs-ui.js never uses innerHTML and loads before app.js', () => {});
test('the gate passes on anyLab, not only membership of the selected lab', () => {});
test('Settings has a hidden Labs nav item and panel; renderLabsSettings hides it for non-hub-admins', () => {});
```

- [ ] **Step 2: Run** `node node_modules/jest/bin/jest.js labs-ui members-ui`.
  Expected: FAIL.
- [ ] **Step 3: Implement.** Mind the `init()` length tests; put new calls
  inside `initLabTitle`, as was done for `initMembersUI`.
- [ ] **Step 4: Run** `node tests/run.js all`. Expected: PASS.
- [ ] **Step 5: Browser check with the harness.** Extend the scratchpad
  `lab-harness.js` with a second lab agent on the same machine. Check:
  - as a hub admin: the switcher shows 2 labs; open a terminal on each;
    Settings → Labs adds a lab and shows the command once;
  - as a member of lab B only: the page opens on lab B with no Labs tab.

  Take screenshots for the report.
- [ ] **Step 6: Checkpoint:** the full suite is green.

---

### Task 11: CHANGELOG, live check, handover

- [ ] **Step 1:** Add a CHANGELOG entry under Unreleased: "Several labs behind
  one hub: lab agent, Settings → Labs, lab switcher, MCP across labs."
- [ ] **Step 2:** Run `/verify`, then the `code-review` skill on the branch, and
  fix the CRITICAL and HIGH findings.
- [ ] **Step 3: STOP and ask the user** before deploying to the Pi. Deploy
  means: back up, upload, check sha256, restart `prateek-term-web`. Also ask
  the user to create `labs.prateek.uk` (tunnel to port 8788, Access Bypass).
- [ ] **Step 4: Live check, after the user's OK.**
  - Create the lab "Prateek's Mac Lab" in Settings → Labs.
  - Run the install command's equivalent on the Mac (`node
    src/web/lab-agent.js` with `LAB_KEY` set, since the Mac has no systemd).
  - Confirm the lab shows online on the page.
  - Through `prateek-term-pi`: `roll_call` lists both labs, and `connect` to a
    Mac Lab profile works.
- [ ] **Step 5:** Report the results with evidence. No commit unless asked.
