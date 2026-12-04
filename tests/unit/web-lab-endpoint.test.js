'use strict';
/**
 * The labs endpoint (labs.<domain>): agents authenticate with a lab key, fetch
 * the agent package, and dial in over WebSocket. Real labs registry, a real
 * listening server on 127.0.0.1 and real ws clients.
 */
const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { WebSocket, WebSocketServer } = require('ws');
const { createMembers } = require('../../src/web/members');
const { createLab } = require('../../src/web/lab');
const { createLabs } = require('../../src/web/labs');
const { createLabEndpoint, createFailureLimit } = require('../../src/web/lab-endpoint');

const HUB = ['boss@x.com'];
let dir; let labs; let ep; let port; let log; let clock; let clients; let changes;

function makeLabs() {
  const localMembers = createMembers(path.join(dir, 'shared', 'members.json'), { hubAdmins: HUB });
  const localLab = createLab(path.join(dir, 'shared', 'lab.json'), {
    defaultName: "Prateek's Lab", isAdmin: (e) => localMembers.isAdmin(e),
  });
  return createLabs({ dataDir: dir, hubAdmins: HUB, localLab, localMembers, now: () => clock });
}

async function start(opts = {}) {
  ep = createLabEndpoint({
    labs, log, now: () => clock,
    tarball: () => Buffer.from('TGZ-BYTES'),
    installScript: () => '#!/bin/sh\necho install\n',
    ...opts,
  });
  const sink = changes; // this endpoint's own list: a previous test's late close must not leak in
  ep.onChange((id) => sink.push(id));
  await new Promise((r) => ep.server.listen(0, '127.0.0.1', r));
  port = ep.server.address().port;
}

function get(urlPath, headers = {}) {
  return new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port, path: urlPath, headers, agent: false }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString() }));
    }).on('error', reject);
  });
}

const bearer = (key, ip) => ({ Authorization: `Bearer ${key}`, ...(ip ? { 'cf-connecting-ip': ip } : {}) });

/** Opens a ws to /agent. Resolves {ws} once open, or {status, body} if the upgrade is refused. */
function dial(headers, urlPath = '/agent') {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}${urlPath}`, { headers });
    clients.push(ws);
    // Recorded from the start, so a close is never missed (public event, not ws internals).
    ws.closedP = new Promise((r) => ws.once('close', (code, reason) => r({ code, reason: String(reason) })));
    ws.on('open', () => resolve({ ws }));
    ws.on('unexpected-response', (req, res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, body: Buffer.concat(chunks).toString() }));
    });
    ws.on('error', reject);
  });
}

const closed = (ws) => ws.closedP;
/** The agent stops answering close frames, as a stuck or hostile one would; the hub's side stays CLOSING. */
const deaf = (ws) => { ws.close = () => {}; return ws; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const nextFrame = (ws) => new Promise((r) => ws.once('message', (m) => r(JSON.parse(String(m)))));
const hello = (ws, protocol = 1, agentVersion = '9.9.9') => ws.send(JSON.stringify({ t: 'hello', protocol, agentVersion }));
const until = async (fn, ms = 2000) => {
  const end = Date.now() + ms;
  while (!fn()) {
    if (Date.now() > end) throw new Error('timed out waiting');
    await new Promise((r) => setTimeout(r, 5));
  }
};

/** A connected, welcomed agent for the lab. */
async function online(key, ip) {
  const { ws } = await dial(bearer(key, ip));
  const welcome = nextFrame(ws);
  hello(ws);
  return { ws, welcome: await welcome };
}

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'web-lab-endpoint-'));
  labs = makeLabs();
  log = jest.fn();
  clock = 1_000_000;
  clients = [];
  changes = [];
});

afterEach(async () => {
  for (const ws of clients) ws.terminate();
  if (ep) {
    ep.server.closeAllConnections();
    await new Promise((r) => ep.server.close(r));
  }
  ep = null;
  fs.rmSync(dir, { recursive: true, force: true });
});

const logged = () => log.mock.calls.map((c) => c.join(' ')).join('\n');

test('no or wrong key → 401 on /agent.tgz and on upgrade; body reveals nothing', async () => {
  const { id, key } = labs.create('boss@x.com', { name: 'Bench', owner: 'bob@y.com' });
  await start();
  for (const headers of [{}, bearer('wrong'), { Authorization: key }, { Authorization: `Basic ${key}` }, { Authorization: `Bearer  ${key}` }]) {
    const r = await get('/agent.tgz', headers);
    expect(r.status).toBe(401);
    expect(r.body).toBe('Unauthorized');
  }
  const up = await dial(bearer('wrong'));
  expect(up.status).toBe(401);
  expect(up.body).toBe('Unauthorized');
  const none = await dial({});
  expect(none.status).toBe(401);
  // An unknown path is not probeable without a key: 401, not 404.
  expect((await get('/nope')).status).toBe(401);
  expect((await get('/nope', bearer(key))).status).toBe(404);
  expect(ep.links.size).toBe(0);
  expect(logged()).not.toContain(key);
  expect(logged()).not.toContain(crypto.createHash('sha256').update(key).digest('hex'));
  expect(logged()).not.toContain(id);
});

test('a valid key fetches the agent package and install script, no-store', async () => {
  const { key } = labs.create('boss@x.com', { name: 'Bench', owner: 'bob@y.com' });
  await start();
  const tgz = await get('/agent.tgz', bearer(key));
  expect(tgz.status).toBe(200);
  expect(tgz.body).toBe('TGZ-BYTES');
  expect(tgz.headers['content-type']).toBe('application/gzip');
  expect(tgz.headers['cache-control']).toBe('no-store');
  expect(tgz.headers['x-content-type-options']).toBe('nosniff');
  const sh = await get('/install.sh?x=1', bearer(key));
  expect(sh.status).toBe(200);
  expect(sh.body).toBe('#!/bin/sh\necho install\n');
  expect(sh.headers['content-type']).toBe('text/x-shellscript; charset=utf-8');
  expect(sh.headers['cache-control']).toBe('no-store');
});

test('install.sh is served with the requester\'s key in its slot, and only that key', async () => {
  const a = labs.create('boss@x.com', { name: 'Bench', owner: 'bob@y.com' });
  const b = labs.create('boss@x.com', { name: 'Other', owner: 'bob@y.com' });
  await start({ installScript: () => "#!/bin/sh\nhub_key='@HUB_LAB_KEY@'\n" });
  const r = await get('/install.sh', bearer(a.key));
  expect(r.status).toBe(200);
  expect(r.body).toBe(`#!/bin/sh\nhub_key='${a.key}'\n`);
  expect(r.body).not.toContain(b.key);
  expect(logged()).not.toContain(a.key);
  expect((await get('/install.sh', bearer('not-a-key'))).status).toBe(401); // no key, no script
});

test('agent package not built → 404 agent package not built (R9)', async () => {
  const { key } = labs.create('boss@x.com', { name: 'Bench', owner: 'bob@y.com' });
  await start({ tarball: () => null, installScript: () => null });
  for (const p of ['/agent.tgz', '/install.sh']) {
    const r = await get(p, bearer(key));
    expect(r.status).toBe(404);
    expect(r.body).toBe('agent package not built');
  }
});

test('valid key + hello{protocol:1} → links.get(id).online() and onChange fired', async () => {
  const { id, key } = labs.create('boss@x.com', { name: 'Bench', owner: 'bob@y.com' });
  await start();
  const { welcome } = await online(key);
  expect(welcome).toEqual({ t: 'welcome', labId: id });
  const link = ep.links.get(id);
  expect(link.online()).toBe(true);
  expect(link.info()).toEqual({ agentVersion: '9.9.9', refused: null });
  expect(changes).toEqual([id]);
  expect(labs.get(id).lastSeen).toBe(new Date(1_000_000).toISOString());
  expect(logged()).not.toContain(key);
});

test('the agent disconnecting makes the link offline, touches lastSeen and fires onChange', async () => {
  const { id, key } = labs.create('boss@x.com', { name: 'Bench', owner: 'bob@y.com' });
  await start();
  const { ws } = await online(key);
  clock = 2_000_000;
  ws.close();
  await until(() => changes.length === 2);
  expect(changes).toEqual([id, id]);
  expect(ep.links.get(id).online()).toBe(false);
  expect(labs.get(id).lastSeen).toBe(new Date(2_000_000).toISOString());
});

test('hello protocol 2 → closed 4001; the lab keeps an offline stub with refused=protocol (R5)', async () => {
  const { id, key } = labs.create('boss@x.com', { name: 'Bench', owner: 'bob@y.com' });
  await start();
  const { ws } = await dial(bearer(key));
  hello(ws, 2, '2.0.0');
  expect(await closed(ws)).toEqual({ code: 4001, reason: 'protocol 1 required' });
  const stub = ep.links.get(id);
  expect(stub.online()).toBe(false);
  expect(stub.info()).toEqual({ agentVersion: '2.0.0', refused: 'protocol' });
  await expect(stub.call('c', 'a@x.com', 'x', [])).rejects.toThrow();
  await expect(stub.agentCall({ email: 'a@x.com' }, 'list_profiles', {})).rejects.toThrow();
  expect(() => { stub.close('c'); stub.dropPerson('a@x.com'); stub.onEvent(() => {}); }).not.toThrow();
  expect(changes).toEqual([id]);
});

test('a first frame that is not a hello → closed 4002', async () => {
  const { key } = labs.create('boss@x.com', { name: 'Bench', owner: 'bob@y.com' });
  await start();
  for (const frame of ['not json', JSON.stringify({ t: 'pong' }), JSON.stringify({ t: 'hello', protocol: '1', agentVersion: 'x' })]) {
    const { ws } = await dial(bearer(key));
    ws.send(frame);
    expect(await closed(ws)).toEqual({ code: 4002, reason: 'hello required' });
  }
  expect(ep.links.size).toBe(0);
  expect(changes).toEqual([]);
});

test('no hello within helloMs → closed 4002', async () => {
  const { key } = labs.create('boss@x.com', { name: 'Bench', owner: 'bob@y.com' });
  await start({ helloMs: 50 });
  const { ws } = await dial(bearer(key));
  expect(await closed(ws)).toEqual({ code: 4002, reason: 'hello required' });
  expect(ep.links.size).toBe(0);
});

test('only /agent upgrades', async () => {
  const { key } = labs.create('boss@x.com', { name: 'Bench', owner: 'bob@y.com' });
  await start();
  expect((await dial(bearer(key), '/other')).status).toBe(404);
  expect((await dial({}, '/other')).status).toBe(401);
});

test('same lab reconnects: old link replaced, its pending call rejects', async () => {
  const { id, key } = labs.create('boss@x.com', { name: 'Bench', owner: 'bob@y.com' });
  await start();
  const a = await online(key);
  const first = ep.links.get(id);
  const asked = nextFrame(a.ws);
  const pending = first.call('conn-1', 'bob@y.com', 'profiles:list', []).then(() => null, (e) => e);
  expect((await asked).t).toBe('call');

  const aClosed = closed(a.ws);
  const b = await online(key);
  expect(await pending).toEqual(new Error('Lab Bench went offline.'));
  expect(await aClosed).toEqual({ code: 4000, reason: 'replaced' });
  expect(b.welcome).toEqual({ t: 'welcome', labId: id });
  const second = ep.links.get(id);
  expect(second).not.toBe(first);
  expect(first.online()).toBe(false);
  // The old socket's close must not clobber the newer link.
  await new Promise((r) => setTimeout(r, 30));
  expect(ep.links.get(id)).toBe(second);
  expect(second.online()).toBe(true);
  expect(changes).toEqual([id, id]);
});

test('11th bad key in a minute → 429, still 429 after a good key from same IP', async () => {
  const { key } = labs.create('boss@x.com', { name: 'Bench', owner: 'bob@y.com' });
  await start();
  for (let i = 0; i < 10; i += 1) expect((await get('/agent.tgz', bearer(`bad${i}`, '203.0.113.9'))).status).toBe(401);
  const blocked = await get('/agent.tgz', bearer('bad', '203.0.113.9'));
  expect(blocked.status).toBe(429);
  expect(blocked.body).toBe('Too many attempts');
  expect((await get('/agent.tgz', bearer(key, '203.0.113.9'))).status).toBe(429);
  expect((await dial(bearer(key, '203.0.113.9'))).status).toBe(429);
  // Another address is unaffected.
  expect((await get('/agent.tgz', bearer(key, '203.0.113.10'))).status).toBe(200);
  clock += 5 * 60 * 1000 - 1;
  expect((await get('/agent.tgz', bearer(key, '203.0.113.9'))).status).toBe(429);
  clock += 1;
  expect((await get('/agent.tgz', bearer(key, '203.0.113.9'))).status).toBe(200);
});

test('failures older than a minute do not count', async () => {
  labs.create('boss@x.com', { name: 'Bench', owner: 'bob@y.com' });
  await start();
  for (let i = 0; i < 9; i += 1) await get('/agent.tgz', bearer('bad', '198.51.100.1'));
  clock += 60 * 1000;
  for (let i = 0; i < 9; i += 1) expect((await get('/agent.tgz', bearer('bad', '198.51.100.1'))).status).toBe(401);
  expect((await get('/agent.tgz', bearer('bad', '198.51.100.1'))).status).toBe(401);
  expect((await get('/agent.tgz', bearer('bad', '198.51.100.1'))).status).toBe(429);
});

test('drop(id) after rotate: socket closed, link offline', async () => {
  const { id, key } = labs.create('boss@x.com', { name: 'Bench', owner: 'bob@y.com' });
  await start();
  const { ws } = await online(key);
  const link = ep.links.get(id);
  const { key: fresh } = labs.rotateKey('boss@x.com', id);
  const wsClosed = closed(ws);
  ep.drop(id);
  expect(ep.links.has(id)).toBe(false);
  expect(changes).toEqual([id, id]);
  expect(await wsClosed).toEqual({ code: 4003, reason: 'dropped' });
  await until(() => !link.online());
  expect(ep.links.has(id)).toBe(false);
  expect((await dial(bearer(key))).status).toBe(401);
  const again = await online(fresh);
  expect(again.welcome).toEqual({ t: 'welcome', labId: id });
  expect(ep.links.get(id).online()).toBe(true);
});

test('drop(id) also closes a socket still waiting for its hello', async () => {
  const { id, key } = labs.create('boss@x.com', { name: 'Bench', owner: 'bob@y.com' });
  // Wait for the hub to have taken the socket in (its upgrade callback ran), not for a guessed delay.
  let tookIn;
  const takenIn = new Promise((r) => { tookIn = r; });
  class SpyServer extends WebSocketServer {
    handleUpgrade(req, socket, head, cb) { super.handleUpgrade(req, socket, head, (ws) => { cb(ws); tookIn(); }); }
  }
  await start({ WebSocketServer: SpyServer });
  const { ws } = await dial(bearer(key));
  await takenIn;
  ep.drop(id);
  expect(await closed(ws)).toEqual({ code: 1006, reason: '' }); // terminated: it never said hello, so no close handshake
  expect(ep.links.has(id)).toBe(false);
});

describe('createFailureLimit', () => {
  test('blocks after max failures in the window, for blockMs', () => {
    let t = 0;
    const lim = createFailureLimit({ now: () => t, max: 3, windowMs: 100, blockMs: 1000 });
    lim.fail('a'); lim.fail('a');
    expect(lim.blocked('a')).toBe(false);
    lim.fail('a');
    expect(lim.blocked('a')).toBe(true);
    expect(lim.blocked('b')).toBe(false);
    t = 999;
    expect(lim.blocked('a')).toBe(true);
    t = 1000;
    expect(lim.blocked('a')).toBe(false);
  });

  test('the tracking map stays bounded however many addresses fail', () => {
    let t = 0;
    const lim = createFailureLimit({ now: () => t, maxEntries: 50 });
    for (let i = 0; i < 1000; i += 1) lim.fail(`10.0.${i >> 8}.${i & 255}`);
    expect(lim.size()).toBeLessThanOrEqual(50);
    t = 61 * 1000;
    lim.fail('late');
    expect(lim.size()).toBe(1);
  });

  test('a blocked address is not evicted while unblocked ones remain', () => {
    const lim = createFailureLimit({ now: () => 0, max: 2, maxEntries: 3 });
    lim.fail('bad'); lim.fail('bad');
    for (let i = 0; i < 10; i += 1) lim.fail(`x${i}`);
    expect(lim.blocked('bad')).toBe(true);
  });
});

describe('fix round 1', () => {
  test('a stale hello after drop() cannot replace the new link', async () => {
    const { id, key } = labs.create('boss@x.com', { name: 'Bench', owner: 'bob@y.com' });
    await start();
    const { ws: a } = await dial(bearer(key));
    deaf(a);
    await sleep(20);
    const { key: fresh } = labs.rotateKey('boss@x.com', id);
    ep.drop(id);
    expect((await closed(a)).code).toBe(1006); // terminated, not left closing
    const b = await online(fresh);
    const link = ep.links.get(id);
    const before = changes.length;
    a.send(JSON.stringify({ t: 'hello', protocol: 1, agentVersion: 'revoked' }));
    a.send(JSON.stringify({ t: 'hello', protocol: 2, agentVersion: 'revoked' }));
    await sleep(100);
    expect(ep.links.get(id)).toBe(link);
    expect(link.online()).toBe(true);
    expect(link.info()).toEqual({ agentVersion: '9.9.9', refused: null });
    expect(b.ws.readyState).toBe(WebSocket.OPEN);
    expect(changes.length).toBe(before);
  });

  test('a stale hello after a hello timeout cannot replace the live link', async () => {
    const { id, key } = labs.create('boss@x.com', { name: 'Bench', owner: 'bob@y.com' });
    await start({ helloMs: 50 });
    const b = await online(key);
    const link = ep.links.get(id);
    const { ws: a } = await dial(bearer(key));
    deaf(a);
    await sleep(120); // the hub has timed a out and is waiting for its close answer
    for (const protocol of [1, 2]) a.send(JSON.stringify({ t: 'hello', protocol, agentVersion: 'late' }));
    await sleep(100);
    expect(ep.links.get(id)).toBe(link);
    expect(link.online()).toBe(true);
    expect(b.ws.readyState).toBe(WebSocket.OPEN);
    expect(changes).toEqual([id]);
    expect((await closed(a)).code).toBe(4002); // the agent still learns why, and the hub cut it after the grace
  });

  test('after drop() the link is inert at once: pending call rejects, later frames are not delivered', async () => {
    const { id, key } = labs.create('boss@x.com', { name: 'Bench', owner: 'bob@y.com' });
    await start();
    const { ws } = await online(key);
    deaf(ws);
    const link = ep.links.get(id);
    const events = [];
    link.onEvent((...e) => events.push(e));
    const asked = nextFrame(ws);
    const pending = link.call('conn-1', 'bob@y.com', 'profiles:list', []).then(() => null, (e) => e);
    const callFrame = await asked;
    clock = 3_000_000;
    ep.drop(id);
    expect(link.online()).toBe(false);
    expect(await pending).toEqual(new Error('Lab Bench went offline.'));
    expect(labs.get(id).lastSeen).toBe(new Date(3_000_000).toISOString());
    ws.send(JSON.stringify({ t: 'event', conn: null, ch: 'terminal:data', payload: { id: 1 } }));
    ws.send(JSON.stringify({ t: 'reply', id: callFrame.id, ok: true, value: 1 }));
    await sleep(100);
    expect(events).toEqual([]);
    // It never answered the close, so the hub cut it after the grace; the code it was sent is 4003.
    expect(await closed(ws)).toEqual({ code: 4003, reason: 'dropped' });
  });

  test('a refused-protocol hello leaves an online link alone', async () => {
    const { id, key } = labs.create('boss@x.com', { name: 'Bench', owner: 'bob@y.com' });
    await start();
    const a = await online(key);
    const link = ep.links.get(id);
    const { ws: b } = await dial(bearer(key));
    hello(b, 2, '2.0.0');
    expect(await closed(b)).toEqual({ code: 4001, reason: 'protocol 1 required' });
    expect(ep.links.get(id)).toBe(link);
    expect(link.online()).toBe(true);
    expect(link.info().refused).toBe(null);
    expect(a.ws.readyState).toBe(WebSocket.OPEN);
    expect(changes).toEqual([id]);
    expect(logged()).toContain(`${id}: refused an agent speaking protocol 2`);
  });

  test('at most 4 sockets per lab may wait for their hello', async () => {
    const { key } = labs.create('boss@x.com', { name: 'Bench', owner: 'bob@y.com' });
    await start();
    const waiting = [];
    for (let i = 0; i < 4; i += 1) waiting.push((await dial(bearer(key))).ws);
    const fifth = await dial(bearer(key));
    expect(fifth.status).toBe(429);
    expect(fifth.body).toBe('Too many connections');
    for (const w of waiting) expect(w.readyState).toBe(WebSocket.OPEN);
    // Once one says hello, there is room again.
    const welcome = nextFrame(waiting[0]);
    hello(waiting[0]);
    await welcome;
    expect((await dial(bearer(key))).ws).toBeDefined();
  });

  test('a lab removed between auth and hello → closed 4003', async () => {
    const { id, key } = labs.create('boss@x.com', { name: 'Bench', owner: 'bob@y.com' });
    await start();
    const { ws } = await dial(bearer(key));
    labs.remove('boss@x.com', id);
    hello(ws);
    expect(await closed(ws)).toEqual({ code: 4003, reason: 'dropped' });
    expect(ep.links.has(id)).toBe(false);
    expect(changes).toEqual([]);
  });

  test('agentVersion is cut to 64 characters', async () => {
    const { id, key } = labs.create('boss@x.com', { name: 'Bench', owner: 'bob@y.com' });
    await start();
    const { ws } = await dial(bearer(key));
    const welcome = nextFrame(ws);
    hello(ws, 1, 'v'.repeat(500));
    await welcome;
    expect(ep.links.get(id).info().agentVersion).toBe('v'.repeat(64));
  });

  test('without cf-connecting-ip the rate limit keys on the socket address', async () => {
    const { key } = labs.create('boss@x.com', { name: 'Bench', owner: 'bob@y.com' });
    await start();
    for (let i = 0; i < 10; i += 1) expect((await get('/agent.tgz', bearer('bad'))).status).toBe(401);
    expect((await get('/agent.tgz', bearer(key))).status).toBe(429);
    expect((await get('/agent.tgz', bearer(key, '203.0.113.5'))).status).toBe(200);
  });
});
