'use strict';
/**
 * The multi-lab hub end to end, in one process: a real hub (web server, labs
 * endpoint and MCP server on 127.0.0.1:0, built by hub.js's buildHub exactly as
 * server.js main() builds it) and real lab agents (runLabAgent) dialling it over
 * real WebSockets. Only Cloudflare Access (a header names the person) and the
 * PTYs (a fake shell) are stand-ins. Pages speak the page's own protocol:
 * {t:'call', id, ch, args} -> {t:'reply', id, ok, value|error}, plus {t:'event'}.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const WebSocket = require('ws');
const { Client } = require('@modelcontextprotocol/sdk/client/index.js');
const { StreamableHTTPClientTransport } = require('@modelcontextprotocol/sdk/client/streamableHttp.js');
const { buildHub } = require('../../src/web/hub');
const { runLabAgent } = require('../../src/web/lab-agent');
const { createUserStore } = require('../../src/web/user-store');

const unix = { isWindows: () => false, resolveCommand: (c) => c, findShell: () => '/bin/sh', loginShellArgs: () => ['-l'] };
const ADMIN = 'admin@x.com';
const ALICE = 'alice@x.com';
const BOB = 'bob@x.com';
const CAROL = 'carol@x.com';

const until = async (fn, ms = 5000) => {
  const end = Date.now() + ms;
  for (;;) {
    const v = fn();
    if (v) return v;
    if (Date.now() > end) throw new Error('condition not met in time');
    await new Promise((r) => setTimeout(r, 10));
  }
};

/** A PTY that behaves like a shell on `host`: prompt, echo, and the agent's exit-code marker. */
function fakeShell(host) {
  const dataCbs = []; const exitCbs = [];
  const emit = (d) => setImmediate(() => dataCbs.forEach((cb) => cb(d)));
  const pty = {
    pid: 1, written: [], killed: false,
    onData: (cb) => dataCbs.push(cb), onExit: (cb) => exitCbs.push(cb), resize() {}, say: (d) => emit(d),
    kill() { if (pty.killed) return; pty.killed = true; exitCbs.forEach((cb) => cb({ exitCode: 0 })); },
    write(d) {
      pty.written.push(d);
      const m = /^(.*) ; printf '(MTERM_DONE_\w+:)%d_MTERM_END' \$\?\r$/.exec(d);
      if (!m) return;
      emit(`${d}\n`);
      emit(`${m[1] === 'hostname' ? host : `ran: ${m[1]}`}\r\n${m[2]}0_MTERM_END\r\n${host} $ `);
    },
  };
  emit(`Welcome\r\n${host} $ `);
  return pty;
}
function spawner(host, list) {
  return () => { const p = fakeShell(host); list.push(p); return p; };
}

const profile = (id, name, host) => ({ id, name, protocol: 'ssh', host, username: 'root', aiEnabled: true });
const tmp = (tag) => fs.mkdtempSync(path.join(os.tmpdir(), `web-multi-lab-${tag}-`));

let ctx;
beforeEach(() => { ctx = { dirs: [], agents: [], pages: [], clients: [], hub: null, logs: [] }; });
afterEach(async () => {
  for (const c of ctx.clients) await c.close().catch(() => {});
  for (const p of ctx.pages) p.ws.terminate();
  for (const a of ctx.agents) await a.stop();
  if (ctx.hub) await ctx.hub.close();
  for (const d of ctx.dirs) fs.rmSync(d, { recursive: true, force: true });
});

/** A hub on 127.0.0.1:0 with every server listening; the header x-test-email is the Access identity. */
async function startHub(prepare = () => {}) {
  const dataDir = tmp('hub');
  ctx.dirs.push(dataDir);
  prepare(dataDir);
  // x-test-service stands in for an Access service token (a JWT with no email).
  const identify = async (req) => {
    const email = req.headers['x-test-email'];
    const service = req.headers['x-test-service'];
    if (email) return { ok: true, email };
    return service ? { ok: true, service } : { ok: false, reason: 'no identity' };
  };
  const spawned = [];
  const hub = buildHub({
    dataDir, env: { ADMIN_EMAILS: ADMIN, HOME: '/', PATH: '/bin' }, spawn: spawner('hub-device', spawned),
    platform: unix, log: (m) => ctx.logs.push(m), SerialPort: null, identify, mcpIdentify: identify,
  });
  ctx.hub = hub;
  const listen = (s) => new Promise((r) => s.listen(0, '127.0.0.1', () => r(s.address().port)));
  const ports = { web: await listen(hub.web), labs: await listen(hub.labsServer), mcp: await listen(hub.mcp) };
  return { hub, dataDir, ports, spawned };
}

/** A remote lab: its own DATA_DIR and profiles, created at the hub (alice owns it), its agent dialling in. */
async function startLab(h, name, profiles, host) {
  const { id, key } = h.hub.labs.create(ADMIN, { name, owner: ALICE });
  const dataDir = tmp(id);
  ctx.dirs.push(dataDir);
  createUserStore(dataDir, { sharedProfiles: true }).saveProfiles(ALICE, profiles);
  const spawned = [];
  const agent = runLabAgent({
    hubUrl: `ws://127.0.0.1:${h.ports.labs}`, key, dataDir, env: { HOME: '/', PATH: '/bin' },
    spawn: spawner(host, spawned), SerialPort: null, platform: unix, log: (m) => ctx.logs.push(m),
  });
  ctx.agents.push(agent);
  await until(() => h.hub.links.get(id) && h.hub.links.get(id).online());
  return { id, key, agent, spawned };
}

/** A browser page: same-origin WebSocket at /ws, signed in as email. */
async function openPage(h, email) {
  const origin = `http://127.0.0.1:${h.ports.web}`;
  const ws = new WebSocket(`ws://127.0.0.1:${h.ports.web}/ws`, { headers: { 'x-test-email': email }, origin });
  const page = { ws, events: [], replies: new Map(), next: 0 };
  ws.on('message', (raw) => {
    const m = JSON.parse(String(raw));
    if (m.t === 'event') page.events.push(m);
    else if (m.t === 'reply') page.replies.get(m.id)(m);
  });
  page.call = (ch, ...args) => new Promise((resolve, reject) => {
    const id = ++page.next;
    page.replies.set(id, (m) => (m.ok ? resolve(m.value) : reject(new Error(m.error))));
    ws.send(JSON.stringify({ t: 'call', id, ch, args }));
  });
  page.seen = (ch, pred = () => true) => page.events.find((e) => e.ch === ch && pred(e.payload));
  await new Promise((r, j) => { ws.once('open', r); ws.once('error', j); });
  await until(() => page.seen('web:identity'));
  ctx.pages.push(page);
  return page;
}

async function mcpClient(h, email, headers = { 'x-test-email': email }) {
  const c = new Client({ name: 'test', version: '1.0.0' });
  await c.connect(new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${h.ports.mcp}/`), {
    requestInit: { headers },
  }));
  ctx.clients.push(c);
  return async (name, args = {}) => {
    const r = await c.callTool({ name, arguments: args });
    return { text: r.content[0].text, isError: !!r.isError };
  };
}

/** Two labs, A and B, both owned by alice, with bob a member of both. */
async function twoLabs() {
  const h = await startHub();
  const A = await startLab(h, 'Lab A', [profile('pa', 'dev-a', '10.0.0.1')], 'device-a');
  const B = await startLab(h, 'Lab B', [profile('pb', 'dev-b', '10.0.0.2')], 'device-b');
  for (const lab of [A, B]) h.hub.labs.members(lab.id).add(ADMIN, BOB, 'member');
  return { h, A, B };
}

const written = (pty) => pty.written.join('');

test('two labs end to end: list, select, open terminal on each, input routed, remove member drops their terminal', async () => {
  const { h, A, B } = await twoLabs();
  const bob = await openPage(h, BOB);

  const list = await bob.call('labs:list');
  expect(list.map((l) => [l.id, l.name, l.online, l.admin])).toEqual(
    expect.arrayContaining([[A.id, 'Lab A', true, false], [B.id, 'Lab B', true, false]]),
  );
  expect(list.map((l) => l.id)).not.toContain('local'); // bob is not in the hub's own lab

  expect(await bob.call('labs:select', A.id)).toEqual({ id: A.id, name: 'Lab A' });
  expect((await bob.call('profiles:load')).map((p) => p.name)).toEqual(['dev-a']);
  const tA = await bob.call('terminal:create', { profileId: 'pa', cols: 80, rows: 24 });
  expect(A.spawned).toHaveLength(1);

  await bob.call('labs:select', B.id);
  expect((await bob.call('profiles:load')).map((p) => p.name)).toEqual(['dev-b']);
  const tB = await bob.call('terminal:create', { profileId: 'pb', cols: 80, rows: 24 });
  expect(B.spawned).toHaveLength(1);
  expect(tB.id).not.toBe(tA.id); // the page's own ids, not the labs'

  // Input goes to the lab that owns the id, whichever lab is selected.
  expect(await bob.call('terminal:input', { id: tA.id, data: 'on-a\r' })).toBe(true);
  expect(await bob.call('terminal:input', { id: tB.id, data: 'on-b\r' })).toBe(true);
  expect(written(A.spawned[0])).toBe('on-a\r');
  expect(written(B.spawned[0])).toBe('on-b\r');
  // Output comes back under the page's id: the banner each shell printed at spawn
  // (it may share a socket read with the create reply), then later output.
  await until(() => bob.seen('terminal:data', (p) => p.id === tA.id && p.data.includes('device-a $')));
  await until(() => bob.seen('terminal:data', (p) => p.id === tB.id && p.data.includes('device-b $')));
  A.spawned[0].say('out-a');
  B.spawned[0].say('out-b');
  await until(() => bob.seen('terminal:data', (p) => p.id === tA.id && p.data === 'out-a'));
  await until(() => bob.seen('terminal:data', (p) => p.id === tB.id && p.data === 'out-b'));
  expect(bob.seen('terminal:data', (p) => p.data === 'out-b').payload.id).toBe(tB.id);

  // Alice (lab B's admin) removes bob from lab B: his B terminal ends, A's does not.
  const alice = await openPage(h, ALICE);
  await alice.call('labs:select', B.id);
  expect(await alice.call('members:remove', BOB)).toBe(true);
  await until(() => bob.seen('terminal:exit', (p) => p.id === tB.id));
  expect(bob.seen('terminal:exit', (p) => p.id === tB.id).payload.exitCode).toBe(-1);
  await until(() => B.spawned[0].killed);
  expect(A.spawned[0].killed).toBe(false);
  expect(bob.seen('terminal:exit', (p) => p.id === tA.id)).toBeUndefined();
  expect(bob.seen('labs:changed')).toBeDefined();
  expect((await bob.call('labs:list')).map((l) => l.id)).toEqual([A.id]);
  expect(await bob.call('terminal:input', { id: tB.id, data: 'x' })).toBe(false); // an id he no longer holds reaches no lab

  const logs = ctx.logs.join('\n');
  expect(logs).not.toContain(A.key);
  expect(logs).not.toContain(B.key);
});

test('MCP: list_profiles shows both labs; connect on lab B; run_command output returns', async () => {
  const { h, A, B } = await twoLabs();
  const call = await mcpClient(h, ALICE);

  const profiles = await call('list_profiles');
  expect(profiles.isError).toBe(false);
  expect(profiles.text).toMatch(/Lab: Lab A \(online\)[\s\S]*dev-a/);
  expect(profiles.text).toMatch(/Lab: Lab B \(online\)[\s\S]*dev-b/);

  const opened = await call('connect', { profileName: 'dev-b' });
  expect(opened.isError).toBe(false);
  expect(opened.text).toMatch(/Connected to: device-b/);
  const sessionId = /ID: (\S+)/.exec(opened.text)[1];
  expect(sessionId.startsWith(`${B.id}:`)).toBe(true);
  expect(B.spawned).toHaveLength(1);
  expect(A.spawned).toHaveLength(0);

  const ran = await call('run_command', { session_id: sessionId, command: 'uname -a' });
  expect(ran.text).toMatch(/Exit code: 0[\s\S]*ran: uname -a/);
  expect(written(B.spawned[0])).toContain('uname -a');

  const sessions = JSON.parse((await call('list_sessions')).text);
  expect(sessions.map((s) => s.id)).toEqual([sessionId]);
  // A session id on a lab you are not in, or made up, is "not found".
  expect((await call('get_status', { session_id: 'zzzzzzzz:1' })).text).toMatch(/not found/);
});

test('stop lab B agent: page gets labs:changed (offline) and terminal:exit; lab A unaffected', async () => {
  const { h, A, B } = await twoLabs();
  const bob = await openPage(h, BOB);
  await bob.call('labs:select', A.id);
  const tA = await bob.call('terminal:create', { profileId: 'pa', cols: 80, rows: 24 });
  await bob.call('labs:select', B.id);
  const tB = await bob.call('terminal:create', { profileId: 'pb', cols: 80, rows: 24 });
  const changedBefore = bob.events.filter((e) => e.ch === 'labs:changed').length;

  await B.agent.stop();

  await until(() => bob.seen('terminal:exit', (p) => p.id === tB.id));
  expect(bob.seen('terminal:exit', (p) => p.id === tB.id).payload.exitCode).toBe(-1);
  await until(() => bob.events.filter((e) => e.ch === 'labs:changed').length > changedBefore);
  const after = await bob.call('labs:list');
  const b = after.find((l) => l.id === B.id);
  expect(b.online).toBe(false);
  expect(typeof b.lastSeen).toBe('string'); // "offline since"
  expect(after.find((l) => l.id === A.id).online).toBe(true);
  await until(() => B.spawned[0].killed); // the lab ends what the dropped connection opened

  // Lab A is untouched: its terminal still takes input, and B's id is gone.
  expect(bob.seen('terminal:exit', (p) => p.id === tA.id)).toBeUndefined();
  expect(await bob.call('terminal:input', { id: tA.id, data: 'still-here\r' })).toBe(true);
  expect(written(A.spawned[0])).toBe('still-here\r');
  expect(A.spawned[0].killed).toBe(false);
  await expect(bob.call('profiles:load')).rejects.toThrow(/Lab B went offline|offline/);
});

test('existing single-lab data dir still works with no labs.json', async () => {
  const h = await startHub((dir) => {
    fs.mkdirSync(path.join(dir, 'shared'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'shared', 'members.json'), JSON.stringify({
      members: { [CAROL]: { role: 'member', addedBy: ADMIN, addedAt: '2026-01-01T00:00:00.000Z' } }, requests: {},
    }));
    fs.writeFileSync(path.join(dir, 'shared', 'lab.json'), JSON.stringify({ name: 'Home Lab' }));
    createUserStore(dir, { sharedProfiles: true }).saveProfiles(CAROL, [profile('h1', 'home-dev', '10.1.1.1')]);
  });
  const labsFile = path.join(h.dataDir, 'shared', 'labs.json');
  const carol = await openPage(h, CAROL);

  expect(await carol.call('members:me')).toMatchObject({ email: CAROL, member: true, labId: 'local', labName: 'Home Lab' });
  expect(await carol.call('labs:list')).toEqual([{
    id: 'local', name: 'Home Lab', owner: null, online: true, lastSeen: null, admin: false, agentVersion: null, refused: null,
  }]);
  expect((await carol.call('profiles:load')).map((p) => p.name)).toEqual(['home-dev']);
  expect(await carol.call('reservations:list')).toMatchObject({ me: CAROL, admin: false });
  const t = await carol.call('terminal:create', { profileId: 'h1', cols: 80, rows: 24 });
  expect(await carol.call('terminal:input', { id: t.id, data: 'hi\r' })).toBe(true);
  expect(written(h.spawned[0])).toBe('hi\r');
  h.spawned[0].say('out-local');
  await until(() => carol.seen('terminal:data', (p) => p.id === t.id && p.data === 'out-local'));

  const call = await mcpClient(h, CAROL);
  expect((await call('list_profiles')).text).toMatch(/Lab: Home Lab \(online\)[\s\S]*home-dev/);
  const opened = await call('connect', { profileName: 'home-dev' });
  const sessionId = /ID: (\S+)/.exec(opened.text)[1];
  expect(sessionId).toMatch(/^local:\d+$/);
  expect((await call('run_command', { session_id: sessionId, command: 'id' })).text).toMatch(/ran: id/);

  // The hub admin removes carol: her page terminal ends, her agent session closes.
  const admin = await openPage(h, ADMIN);
  expect(await admin.call('members:remove', CAROL)).toBe(true);
  await until(() => carol.seen('terminal:exit', (p) => p.id === t.id));
  await until(() => h.spawned.every((p) => p.killed));
  expect(h.spawned).toHaveLength(2);
  await expect(carol.call('profiles:load')).rejects.toThrow(/not a member/);

  expect(fs.existsSync(labsFile)).toBe(false); // nothing new written for a single-lab hub
});

test('a reservation on lab B: bob holds dev-b, carol is refused on lab B (page and MCP) but not on lab A; release lets her in', async () => {
  const h = await startHub();
  // Lab A also has a device whose profile id is "pb": a reservation is per lab, so B's must not reach it.
  const A = await startLab(h, 'Lab A', [profile('pa', 'dev-a', '10.0.0.1'), profile('pb', 'dev-a2', '10.0.0.3')], 'device-a');
  const B = await startLab(h, 'Lab B', [profile('pb', 'dev-b', '10.0.0.2')], 'device-b');
  for (const lab of [A, B]) {
    h.hub.labs.members(lab.id).add(ADMIN, BOB, 'member');
    h.hub.labs.members(lab.id).add(ADMIN, CAROL, 'member');
  }
  const bob = await openPage(h, BOB);
  const carol = await openPage(h, CAROL);

  await bob.call('labs:select', B.id);
  expect(await bob.call('reservations:reserve', 'pb', 30)).toBe(true);
  const onB = await bob.call('reservations:list');
  expect(onB.items.pb).toMatchObject({ holder: BOB });
  await until(() => bob.seen('reservations:changed', (p) => p.items && p.items.pb));

  // Carol on lab B: the page's terminal:create and the agent's connect are both refused, naming the holder.
  await carol.call('labs:select', B.id);
  await expect(carol.call('terminal:create', { profileId: 'pb', cols: 80, rows: 24 })).rejects.toThrow(/Reserved by bob@x\.com/);
  const carolMcp = await mcpClient(h, CAROL);
  const refused = await carolMcp('connect', { profileName: 'dev-b' });
  expect(refused.isError).toBe(true);
  expect(refused.text).toMatch(/Reserved by bob@x\.com/);
  expect(B.spawned).toHaveLength(0);

  // Lab A is untouched: its reservations are its own, even for a profile with the same id.
  await carol.call('labs:select', A.id);
  expect((await carol.call('reservations:list')).items).toEqual({});
  const tA = await carol.call('terminal:create', { profileId: 'pb', cols: 80, rows: 24 });
  expect(typeof tA.id).toBe('number');
  const tA2 = await carol.call('terminal:create', { profileId: 'pa', cols: 80, rows: 24 });
  expect(tA2.id).not.toBe(tA.id);
  const onA = await carolMcp('connect', { profileName: 'dev-a2' });
  expect(onA.isError).toBe(false);
  expect(A.spawned).toHaveLength(3);

  // The holder may still open it.
  const tBob = await bob.call('terminal:create', { profileId: 'pb', cols: 80, rows: 24 });
  expect(typeof tBob.id).toBe('number');
  expect(B.spawned).toHaveLength(1);

  // Release: carol gets in, from the page and from MCP.
  expect(await bob.call('reservations:release', 'pb')).toBe(true);
  await carol.call('labs:select', B.id);
  expect((await carol.call('reservations:list')).items).toEqual({});
  const tB = await carol.call('terminal:create', { profileId: 'pb', cols: 80, rows: 24 });
  expect(typeof tB.id).toBe('number');
  const opened = await carolMcp('connect', { profileName: 'dev-b' });
  expect(opened.isError).toBe(false);
  expect(opened.text).toMatch(/Connected to: device-b/);
  expect(B.spawned).toHaveLength(3);
});

test('hub.js: a corrupt service-tokens.json reads as {} and the log names the error, never the contents', async () => {
  const SECRET = 'do-not-log-me-0123456789';
  const h = await startHub((dir) => {
    fs.writeFileSync(path.join(dir, 'service-tokens.json'), `{"svc.access": "${ALICE}", "x": "${SECRET}"`); // truncated JSON
  });
  const call = await mcpClient(h, null, { 'x-test-service': 'svc.access' });
  // {} links the token to nobody: it acts as itself, which is in no lab.
  const rc = await call('roll_call');
  expect(rc.text).toMatch(/^Acting for: service:svc\.access$/m);
  const tokenFile = path.join(h.dataDir, 'service-tokens.json');
  const lines = ctx.logs.filter((l) => l.startsWith('[mcp] cannot read'));
  expect(lines.length).toBeGreaterThan(0);
  for (const l of lines) expect(l).toBe(`[mcp] cannot read ${tokenFile} (SyntaxError)`);
  const all = ctx.logs.join('\n');
  expect(all).not.toContain(SECRET);
  expect(all).not.toContain('svc.access": ');

  // A good file links the token to alice (the control for the case above).
  fs.writeFileSync(tokenFile, JSON.stringify({ 'svc.access': ALICE }));
  expect((await call('roll_call')).text).toMatch(/^Acting for: alice@x\.com$/m);
});

/** GET a path on the labs endpoint with a lab key. */
function labsGet(h, p, key) {
  return new Promise((resolve, reject) => {
    require('http').get({ host: '127.0.0.1', port: h.ports.labs, path: p, headers: { Authorization: `Bearer ${key}` } }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (d) => { body += d; });
      res.on('end', () => resolve({ status: res.statusCode, body }));
    }).on('error', reject);
  });
}

test('hub.js: a missing agent package is 404 "agent package not built"', async () => {
  const h = await startHub();
  const { key } = h.hub.labs.create(ADMIN, { name: 'Lab A', owner: ALICE });
  expect(await labsGet(h, '/agent.tgz', key)).toEqual({ status: 404, body: 'agent package not built' });
  expect(await labsGet(h, '/install.sh', key)).toEqual({ status: 404, body: 'agent package not built' });
});

// hub.js packageFile() returns null (404 "not built") only for ENOENT and rethrows
// anything else, so an unreadable package is told apart from a missing one.
// (Was a bug: sendPackage turned that throw into 404 "not built"; it now answers 500.)
test('hub.js: an agent package read error other than ENOENT is not reported as 404 "agent package not built"', async () => {
  const h = await startHub((dir) => {
    fs.mkdirSync(path.join(dir, 'lab-agent', 'agent.tgz'), { recursive: true }); // reading a directory: EISDIR
  });
  const { key } = h.hub.labs.create(ADMIN, { name: 'Lab A', owner: ALICE });
  const res = await labsGet(h, '/agent.tgz', key);
  expect(ctx.logs.join('\n')).toMatch(/\[labs\] could not read the agent package \(\w+\)/);
  expect(res.body).not.toBe('agent package not built');
  expect(res.status).toBeGreaterThanOrEqual(500);
});
