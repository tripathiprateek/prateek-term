/**
 * The hub's browser router: each page call goes to the hub itself or to one
 * lab's LabLink, after a membership check. Terminal and serial ids are
 * renumbered per page so two labs can never collide, and a page can only reach
 * ids it was given. Events from a lab reach only the pages they belong to.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createMembers } = require('../../src/web/members');
const { createLab } = require('../../src/web/lab');
const { createLabs } = require('../../src/web/labs');
const { createUserStore } = require('../../src/web/user-store');
const { createHubRpc } = require('../../src/web/hub-rpc');

const HUB = ['boss@x.com'];
const NOT_ADOPTED = { success: false, lostOutput: false, authPending: false };

/** A LabLink that records what it is asked and can emit events. */
function fakeLink(name, { agentVersion = null } = {}) {
  let nextPty = 0; let nextSerial = 0;
  const handlers = [];
  const link = {
    calls: [], closed: [], up: true, error: null,
    async call(connId, email, ch, args, as) {
      link.calls.push({ connId, email, ch, args, as });
      if (!link.up) throw new Error(`Lab ${name} went offline.`);
      if (ch === 'terminal:create') return { id: ++nextPty, debugCmd: null, authPending: false };
      if (ch === 'serial:connect') return { id: `serial-${++nextSerial}` };
      if (ch === 'profiles:load') return [{ id: 'p1', name: `${name} router` }];
      if (ch === 'terminal:adopt') return { success: true, lostOutput: false, authPending: false };
      return true;
    },
    close(connId) { link.closed.push(connId); },
    agentCall: async () => null,
    dropPerson() {},
    onEvent(fn) { handlers.push(fn); },
    online: () => link.up,
    info: () => ({ agentVersion, refused: null }),
    emit: (connId, ch, payload) => handlers.forEach((fn) => fn(connId, ch, payload)),
    chans: () => link.calls.map((x) => x.ch),
  };
  return link;
}

let dir; let store; let labs; let links; let local; let labB; let B; let hub; let pages; let drop; let localRpc; let logged;

function page(email, id) {
  const sent = [];
  const c = { id, email, sent, owner: { id, send: (ch, p) => sent.push([ch, p]), isDestroyed: () => false } };
  pages.push(c);
  return c;
}
const got = (c, ch) => c.sent.filter(([x]) => x === ch).map(([, p]) => p);

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'web-hub-rpc-'));
  store = createUserStore(dir, { sharedProfiles: true });
  const localMembers = createMembers(path.join(dir, 'shared', 'members.json'), { hubAdmins: HUB });
  const localLab = createLab(path.join(dir, 'shared', 'lab.json'), { defaultName: "Prateek's Lab", isAdmin: localMembers.isAdmin });
  labs = createLabs({ dataDir: dir, hubAdmins: HUB, localLab, localMembers });
  localMembers.add('boss@x.com', 'alice@x.com');
  localMembers.add('boss@x.com', 'carol@x.com');
  B = labs.create('boss@x.com', { name: 'Bench B', owner: 'bob@y.com' }).id;
  labs.members(B).add('bob@y.com', 'alice@x.com');
  local = fakeLink('local');
  labB = fakeLink('Bench B', { agentVersion: '1.2.3' });
  links = new Map([['local', local], [B, labB]]);
  pages = [];
  logged = [];
  drop = jest.fn();
  localRpc = {
    calls: [],
    async handle(c, ch, args) {
      localRpc.calls.push(ch);
      if (ch === 'settings:load') return store.loadJSON(c.email, 'settings', {});
      if (ch === 'settings:save') { store.saveJSON(c.email, 'settings', args[0]); return true; }
      return null;
    },
    close() {},
  };
  hub = createHubRpc({
    labs, links, localRpc, store, drop,
    log: (m) => logged.push(m),
    broadcast: (ch, p) => pages.forEach((c) => c.owner.send(ch, p)),
    env: {},
  });
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

describe('ids a page may use', () => {
  test('an id from another conn or never issued returns false and reaches no link', async () => {
    const a1 = page('alice@x.com', 'c1');
    const a2 = page('alice@x.com', 'c2');
    const { id } = await hub.handle(a1, 'terminal:create', [{}]);
    expect(id).toBe(1);
    const before = local.calls.length;
    expect(await hub.handle(a2, 'terminal:input', [{ id, data: 'rm -rf /\r' }])).toBe(false);
    expect(await hub.handle(a2, 'terminal:kill', [{ id }])).toBe(false);
    expect(await hub.handle(a2, 'terminal:adopt', [id])).toEqual(NOT_ADOPTED);
    expect(await hub.handle(a1, 'terminal:input', [{ id: 99, data: 'x' }])).toBe(false);
    expect(await hub.handle(a1, 'terminal:resize', [{ id: '1abc', cols: 80, rows: 24 }])).toBe(false);
    // Only the exact id handed out: no coercion of true, "1" or " 1 " to 1.
    for (const bad of [true, '1', ' 1 ', 1.0000001, [1], { valueOf: () => 1 }]) {
      expect(await hub.handle(a1, 'terminal:input', [{ id: bad, data: 'x' }])).toBe(false);
    }
    expect(await hub.handle(a1, 'terminal:adopt', ['1'])).toEqual(NOT_ADOPTED);
    expect(await hub.handle(a1, 'terminal:adopt', [42])).toEqual(NOT_ADOPTED);
    expect(await hub.handle(a1, 'serial:write', [{ id: 'serial-1', data: 'x' }])).toBe(false);
    expect(await hub.handle(a1, 'serial:close', [{}])).toBe(false);
    expect(await hub.handle(a1, 'terminal:input', [])).toBe(false);
    expect(local.calls.length).toBe(before);
    expect(labB.calls).toEqual([]);
  });

  test('two labs both return pty 1: page sees distinct ids and input goes to the right lab', async () => {
    const a = page('alice@x.com', 'c1');
    const onLocal = await hub.handle(a, 'terminal:create', [{ profileId: 'p1' }]);
    await hub.handle(a, 'labs:select', [{ id: B }]);
    const onB = await hub.handle(a, 'terminal:create', [{ profileId: 'p1' }]);
    expect(onLocal.id).toBe(1);
    expect(onB.id).toBe(2);
    await hub.handle(a, 'terminal:input', [{ id: 2, data: 'on B' }]);
    await hub.handle(a, 'terminal:input', [{ id: 1, data: 'on local' }]);
    expect(labB.calls.filter((x) => x.ch === 'terminal:input').map((x) => x.args)).toEqual([[{ id: 1, data: 'on B' }]]);
    expect(local.calls.filter((x) => x.ch === 'terminal:input').map((x) => x.args)).toEqual([[{ id: 1, data: 'on local' }]]);
    // Events come back with the page's ids.
    local.emit('c1', 'terminal:data', { id: 1, data: 'L' });
    labB.emit('c1', 'terminal:data', { id: 1, data: 'B' });
    labB.emit('c1', 'terminal:auth', { id: 1, pending: false });
    expect(got(a, 'terminal:data')).toEqual([{ id: 1, data: 'L' }, { id: 2, data: 'B' }]);
    expect(got(a, 'terminal:auth')).toEqual([{ id: 2, pending: false }]);
    // Serial ids are renumbered too, and adopt passes the lab's bare id.
    const s = await hub.handle(a, 'serial:connect', [{ profileId: 'p1' }]);
    expect(s).toEqual({ id: 'serial-3' });
    await hub.handle(a, 'serial:write', [{ id: 'serial-3', data: 'AT' }]);
    expect(labB.calls.find((x) => x.ch === 'serial:write').args).toEqual([{ id: 'serial-1', data: 'AT' }]);
    labB.emit('c1', 'serial:data', { id: 'serial-1', data: 'OK' });
    expect(got(a, 'serial:data')).toEqual([{ id: 'serial-3', data: 'OK' }]);
    expect(await hub.handle(a, 'terminal:adopt', [2])).toMatchObject({ success: true });
    expect(labB.calls.find((x) => x.ch === 'terminal:adopt').args).toEqual([1]);
  });

  test('an exit forgets the id: later events and calls for it go nowhere', async () => {
    const a = page('alice@x.com', 'c1');
    const { id } = await hub.handle(a, 'terminal:create', [{}]);
    local.emit('c1', 'terminal:exit', { id: 1, exitCode: 0 });
    expect(got(a, 'terminal:exit')).toEqual([{ id, exitCode: 0 }]);
    local.emit('c1', 'terminal:data', { id: 1, data: 'late' });
    expect(got(a, 'terminal:data')).toEqual([]);
    expect(await hub.handle(a, 'terminal:input', [{ id, data: 'x' }])).toBe(false);
  });
});

describe('events from labs', () => {
  test('an event addressed to a conn that never used that lab is dropped', async () => {
    const a = page('alice@x.com', 'c1');
    await hub.handle(a, 'terminal:create', [{}]); // used local only
    labB.emit('c1', 'terminal:data', { id: 1, data: 'from B' });
    labB.emit('c1', 'profiles:changed', {});
    local.emit('c1', 'terminal:data', { id: 7, data: 'unmapped' });
    local.emit('c-other', 'terminal:data', { id: 1, data: 'someone else' });
    local.emit('c1', 'web:identity', { email: 'boss@x.com' }); // a lab cannot speak for the hub
    expect(a.sent).toEqual([]);
  });

  test('a lab-wide event reaches only pages with that lab selected', async () => {
    const a = page('alice@x.com', 'c1');
    const c = page('carol@x.com', 'c2');
    await hub.handle(a, 'labs:select', [{ id: B }]);
    await hub.handle(c, 'renderer:ready', []);
    labB.emit(null, 'profiles:changed', {});
    labB.emit(null, 'reservations:changed', { holds: [] });
    labB.emit(null, 'terminal:data', { id: 1, data: 'no page id' });
    local.emit(null, 'profiles:changed', {});
    expect(a.sent).toEqual([['profiles:changed', {}], ['reservations:changed', { holds: [] }]]);
    expect(c.sent).toEqual([['profiles:changed', {}]]);
  });

  test('a signed-in person in no lab (selection falls back to local) gets no local lab-wide event', async () => {
    const eve = page('eve@z.com', 'c1');
    const a = page('alice@x.com', 'c2');
    expect(await hub.handle(eve, 'members:me', [])).toMatchObject({ labId: 'local', member: false });
    await hub.handle(a, 'renderer:ready', []);
    local.emit(null, 'reservations:changed', { holds: [{ email: 'alice@x.com' }] });
    local.emit(null, 'profiles:changed', {});
    expect(eve.sent).toEqual([]);
    expect(a.sent).toEqual([['reservations:changed', { holds: [{ email: 'alice@x.com' }] }], ['profiles:changed', {}]]);
  });

  test('a page still on a lab it was removed from (no dropPerson yet) gets none of its news', async () => {
    const a = page('alice@x.com', 'c1');
    await hub.handle(a, 'labs:select', [{ id: B }]);
    labs.members(B).remove('bob@y.com', 'alice@x.com');
    labB.emit(null, 'reservations:changed', { holds: [] });
    expect(a.sent).toEqual([]);
  });

  test('an addressed event without an id reaches the page only while that lab is selected', async () => {
    const a = page('alice@x.com', 'c1');
    await hub.handle(a, 'profiles:load', []); // used local
    await hub.handle(a, 'labs:select', [{ id: B }]);
    local.emit('c1', 'profiles:changed', {});
    local.emit('c1', 'reservations:changed', { holds: [] });
    expect(a.sent).toEqual([]);
    await hub.handle(a, 'labs:select', [{ id: 'local' }]);
    local.emit('c1', 'profiles:changed', {});
    expect(a.sent).toEqual([['profiles:changed', {}]]);
  });

  test('labsChanged subscribes links added later and tells every page', async () => {
    const a = page('alice@x.com', 'c1');
    const c = page('carol@x.com', 'c2');
    await hub.handle(a, 'labs:select', [{ id: B }]);
    const newB = fakeLink('Bench B');
    links.set(B, newB);
    hub.labsChanged();
    expect(got(a, 'labs:changed')).toEqual([{}]);
    expect(got(c, 'labs:changed')).toEqual([{}]);
    newB.emit(null, 'profiles:changed', {});
    expect(got(a, 'profiles:changed')).toEqual([{}]);
  });
});

describe('membership and the selected lab', () => {
  test('non-member of the selected lab: profiles:load refused with the lab name', async () => {
    const a = page('alice@x.com', 'c1');
    await hub.handle(a, 'labs:select', [{ id: B }]);
    labs.members(B).remove('bob@y.com', 'alice@x.com');
    await expect(hub.handle(a, 'profiles:load', []))
      .rejects.toThrow("You're not a member of Bench B. Ask a lab admin to add alice@x.com.");
    await expect(hub.handle(a, 'terminal:create', [{}])).rejects.toThrow(/not a member of Bench B/);
    expect(labB.calls).toEqual([]);
    // Someone in no lab at all is refused on the local lab, with its name.
    const eve = page('eve@z.com', 'c9');
    await expect(hub.handle(eve, 'profiles:load', []))
      .rejects.toThrow("You're not a member of Prateek's Lab. Ask a lab admin to add eve@z.com.");
    expect(local.calls).toEqual([]);
  });

  test('a person in no lab gets [] from labs:list, may ask who they are and request access, and nothing else', async () => {
    const eve = page('eve@z.com', 'c1');
    expect(await hub.handle(eve, 'labs:list', [])).toEqual([]);
    expect(await hub.handle(eve, 'renderer:ready', [])).toBe(null);
    await expect(hub.handle(eve, 'settings:load', [])).rejects.toThrow(/not a member of Prateek's Lab/);
    await expect(hub.handle(eve, 'session:load', [])).rejects.toThrow(/not a member/);
    await expect(hub.handle(eve, 'members:list', [])).rejects.toThrow(/not a member/);
    await expect(hub.handle(eve, 'lab:info', [])).rejects.toThrow(/not a member/);
    expect(localRpc.calls).toEqual(['renderer:ready']);
    expect(await hub.handle(eve, 'members:me', [])).toEqual({
      email: 'eve@z.com', member: false, admin: false, hubAdmin: false, requested: false,
      labName: "Prateek's Lab", labId: 'local', anyLab: false,
    });
    expect(await hub.handle(eve, 'members:request', [])).toBe(true);
    expect(labs.members('local').me('eve@z.com').requested).toBe(true);
    expect(got(eve, 'members:changed')).toEqual([{}]);
  });

  test('members:request always goes to the local lab, whatever is selected', async () => {
    labs.members(B).add('bob@y.com', 'dan@q.com');
    const dan = page('dan@q.com', 'c1');
    expect(await hub.handle(dan, 'members:me', [])).toMatchObject({ labId: B, labName: 'Bench B', member: true, anyLab: true });
    expect(await hub.handle(dan, 'members:request', [])).toBe(true);
    expect(labs.members('local').me('dan@q.com').requested).toBe(true);
    expect(labs.members(B).me('dan@q.com').requested).toBe(false);
  });

  test('labs:select persists; a new conn starts on it; settings:save cannot clobber it', async () => {
    store.saveJSON('alice@x.com', 'settings', { theme: 'dark' });
    const a = page('alice@x.com', 'c1');
    expect(await hub.handle(a, 'labs:select', [{ id: B }])).toEqual({ id: B, name: 'Bench B' });
    expect(store.loadJSON('alice@x.com', 'settings', {})).toEqual({ theme: 'dark', selectedLab: B });
    // A page saving settings it loaded earlier keeps the stored selection.
    await hub.handle(a, 'settings:save', [{ theme: 'light', selectedLab: 'local' }]);
    expect(store.loadJSON('alice@x.com', 'settings', {})).toEqual({ theme: 'light', selectedLab: B });
    const a2 = page('alice@x.com', 'c2');
    expect(await hub.handle(a2, 'profiles:load', [])).toEqual([{ id: 'p1', name: 'Bench B router' }]);
    expect(local.chans()).toEqual([]);
    // A lab you are not in looks the same as one that does not exist.
    const c = page('carol@x.com', 'c3');
    await expect(hub.handle(c, 'labs:select', [{ id: B }])).rejects.toThrow(`No lab with id "${B}".`);
    await expect(hub.handle(c, 'labs:select', [{ id: 'zzzzzzzz' }])).rejects.toThrow('No lab with id "zzzzzzzz".');
  });

  test('initial lab: saved if still a member, else local, else first by name', async () => {
    store.saveJSON('alice@x.com', 'settings', { selectedLab: 'nonexist' });
    expect(await hub.handle(page('alice@x.com', 'c1'), 'members:me', [])).toMatchObject({ labId: 'local' });
    const Z = labs.create('boss@x.com', { name: 'Zed', owner: 'dan@q.com' }).id;
    const A = labs.create('boss@x.com', { name: 'Alpha', owner: 'dan@q.com' }).id;
    expect(await hub.handle(page('dan@q.com', 'c2'), 'members:me', [])).toMatchObject({ labId: A, labName: 'Alpha' });
    store.saveJSON('dan@q.com', 'settings', { selectedLab: Z });
    expect(await hub.handle(page('dan@q.com', 'c3'), 'members:me', [])).toMatchObject({ labId: Z });
  });

  test('as.admin and as.localShell are filled from members and settings', async () => {
    const bob = page('bob@y.com', 'c1');
    const a = page('alice@x.com', 'c2');
    store.saveJSON('alice@x.com', 'settings', { webLocalShell: false });
    await hub.handle(bob, 'terminal:create', [{}]); // bob is only in B: it is his start lab
    await hub.handle(a, 'labs:select', [{ id: B }]);
    const s = await hub.handle(a, 'serial:connect', [{ profileId: 'p1' }]);
    expect(labB.calls.map((x) => [x.connId, x.email, x.as])).toEqual([
      ['c1', 'bob@y.com', { email: 'bob@y.com', admin: true, localShell: true }],
      ['c2', 'alice@x.com', { email: 'alice@x.com', admin: false, localShell: false }],
    ]);
    // Calls that open nothing do not read settings (keystrokes): as has no localShell.
    const reads = jest.spyOn(store, 'loadJSON');
    await hub.handle(a, 'serial:write', [{ id: s.id, data: 'AT' }]);
    await hub.handle(a, 'profiles:load', []);
    expect(reads.mock.calls.filter(([, name]) => name === 'settings')).toEqual([]);
    reads.mockRestore();
    expect(labB.calls.slice(2).map((x) => x.as)).toEqual([
      { email: 'alice@x.com', admin: false }, { email: 'alice@x.com', admin: false },
    ]);
    const boss = page('boss@x.com', 'c3');
    await hub.handle(boss, 'terminal:create', [{}]);
    expect(local.calls[0].as).toEqual({ email: 'boss@x.com', admin: true, localShell: true });
  });

  test('switching labs keeps terminals on the old lab working', async () => {
    const a = page('alice@x.com', 'c1');
    const { id } = await hub.handle(a, 'terminal:create', [{}]);
    await hub.handle(a, 'labs:select', [{ id: B }]);
    expect(await hub.handle(a, 'terminal:input', [{ id, data: 'ls\r' }])).toBe(true);
    expect(local.calls.map((x) => x.ch)).toEqual(['terminal:create', 'terminal:input']);
    local.emit('c1', 'terminal:data', { id: 1, data: 'out' });
    expect(got(a, 'terminal:data')).toEqual([{ id, data: 'out' }]);
    await hub.handle(a, 'profiles:load', []);
    expect(labB.chans()).toEqual(['profiles:load']);
  });

  test('channels routed to the selected lab; unknown channels answer null', async () => {
    const a = page('alice@x.com', 'c1');
    await hub.handle(a, 'labs:select', [{ id: B }]);
    for (const ch of ['profiles:save', 'profiles:parse-ssh-config', 'connection:connect', 'reservations:list', 'serial:list-ports']) {
      await hub.handle(a, ch, []);
    }
    expect(labB.chans()).toEqual(['profiles:save', 'profiles:parse-ssh-config', 'connection:connect', 'reservations:list', 'serial:list-ports']);
    expect(await hub.handle(a, 'no:such', [])).toBe(null);
    await hub.handle(a, 'settings:load', []);
    await hub.handle(a, 'session:load', []);
    expect(localRpc.calls).toEqual(['settings:load', 'session:load']);
    expect(local.calls).toEqual([]);
  });

  test('an offline lab fails with its own error; a known lab with no link yet is "offline", not "No lab"', async () => {
    const a = page('alice@x.com', 'c1');
    await hub.handle(a, 'labs:select', [{ id: B }]);
    labB.up = false;
    await expect(hub.handle(a, 'profiles:load', [])).rejects.toThrow('Lab Bench B went offline.');
    // Freshly added, after a hub restart, or just key-rotated: known, but no agent connected.
    links.delete(B);
    await expect(hub.handle(a, 'profiles:load', [])).rejects.toThrow('Lab "Bench B" is offline.');
    await expect(hub.handle(a, 'terminal:create', [{}])).rejects.toThrow('Lab "Bench B" is offline.');
    expect((await hub.handle(a, 'labs:list', [])).find((l) => l.id === B)).toMatchObject({ online: false });
  });
  test('a refusal naming a lab that has vanished says "this lab" instead of crashing', async () => {
    labs.members(B).add('bob@y.com', 'dan@q.com');
    const dan = page('dan@q.com', 'c1');
    expect(await hub.handle(dan, 'members:me', [])).toMatchObject({ labId: B });
    labs.remove('boss@x.com', B); // straight in the registry: the hub was not told
    await expect(hub.handle(dan, 'settings:load', []))
      .rejects.toThrow("You're not a member of this lab. Ask a lab admin to add dan@q.com.");
  });
});

describe('labs:* channels', () => {
  test('labs:list returns only my labs; hub admin sees all', async () => {
    const C = labs.create('boss@x.com', { name: 'Cellar', owner: 'zed@q.com' }).id;
    const item = (id, name, owner, admin, online, agentVersion) => ({ id, name, owner, online, lastSeen: null, admin, agentVersion, refused: null });
    expect(await hub.handle(page('alice@x.com', 'c1'), 'labs:list', [])).toEqual([
      item('local', "Prateek's Lab", null, false, true, null),
      item(B, 'Bench B', 'bob@y.com', false, true, '1.2.3'),
    ]);
    expect(await hub.handle(page('carol@x.com', 'c2'), 'labs:list', [])).toEqual([item('local', "Prateek's Lab", null, false, true, null)]);
    labB.up = false;
    expect(await hub.handle(page('boss@x.com', 'c3'), 'labs:list', [])).toEqual([
      item('local', "Prateek's Lab", null, true, true, null),
      item(B, 'Bench B', 'bob@y.com', true, false, '1.2.3'),
      item(C, 'Cellar', 'zed@q.com', true, false, null),
    ]);
  });

  test('labs:create returns installCommand containing the key; labs:list never contains it', async () => {
    const boss = page('boss@x.com', 'c1');
    await expect(hub.handle(page('alice@x.com', 'c2'), 'labs:create', [{ name: 'X', owner: 'alice@x.com' }]))
      .rejects.toThrow('Only a hub admin can manage labs.');
    const r = await hub.handle(boss, 'labs:create', [{ name: 'New Lab', owner: 'nina@q.com' }]);
    expect(Object.keys(r).sort()).toEqual(['id', 'installCommand']);
    const key = r.installCommand.match(/Bearer ([A-Za-z0-9_-]{43})"/)[1];
    expect(r.installCommand).toBe(`curl -fsSL --proto '=https' -H "Authorization: Bearer ${key}" https://labs.prateek.uk/install.sh | sudo bash`);
    expect(labs.verifyKey(key)).toBe(r.id);
    const listed = JSON.stringify(await hub.handle(boss, 'labs:list', []));
    expect(listed).toContain('New Lab');
    expect(listed).not.toContain(key);
    expect(listed).not.toMatch(/keyHash|[0-9a-f]{64}/);
    expect(logged.join('\n')).not.toContain(key);
    expect(got(boss, 'labs:changed').length).toBeGreaterThan(0);
  });

  test('LABS_HOST changes the install host; rotate-key returns a new command and drops the lab', async () => {
    const h = createHubRpc({ labs, links, localRpc, store, drop, log: () => {}, broadcast: () => {}, env: { LABS_HOST: 'labs.example.org' } });
    const boss = page('boss@x.com', 'c1');
    const r = await h.handle(boss, 'labs:rotate-key', [{ id: B }]);
    expect(Object.keys(r)).toEqual(['installCommand']);
    const key = r.installCommand.match(/Bearer ([A-Za-z0-9_-]{43})"/)[1];
    // A non-default hub: install.sh must also dial and download from it, so HUB_URL (not a secret) goes through sudo.
    // The key never does: sudo logs the environment it keeps, so it is only in curl's header (the hub bakes it into the script).
    expect(r.installCommand).toBe(`curl -fsSL --proto '=https' -H "Authorization: Bearer ${key}" https://labs.example.org/install.sh | HUB_URL=https://labs.example.org sudo --preserve-env=HUB_URL bash`);
    expect(r.installCommand.split(key).length).toBe(2); // the key appears once, in the header);
    expect(drop).toHaveBeenCalledWith(B);
  });

  test('LABS_HOST set to the default host keeps today\'s exact command', async () => {
    const h = createHubRpc({ labs, links, localRpc, store, drop, log: () => {}, broadcast: () => {}, env: { LABS_HOST: 'labs.prateek.uk' } });
    const r = await h.handle(page('boss@x.com', 'c1'), 'labs:rotate-key', [{ id: B }]);
    const key = r.installCommand.match(/Bearer ([A-Za-z0-9_-]{43})"/)[1];
    expect(r.installCommand).toBe(`curl -fsSL --proto '=https' -H "Authorization: Bearer ${key}" https://labs.prateek.uk/install.sh | sudo bash`);
  });

  test('labs:remove while selected: page gets labs:changed and falls back to local', async () => {
    const a = page('alice@x.com', 'c1');
    const c = page('carol@x.com', 'c2');
    await hub.handle(a, 'labs:select', [{ id: B }]);
    const { id } = await hub.handle(a, 'terminal:create', [{}]);
    // The endpoint's drop ends the link, which reports its open terminals as exited.
    drop.mockImplementation((labId) => { labB.emit('c1', 'terminal:exit', { id: 1, exitCode: -1 }); links.delete(labId); });
    expect(await hub.handle(page('boss@x.com', 'c3'), 'labs:remove', [{ id: B }])).toBe(true);
    expect(drop).toHaveBeenCalledWith(B);
    expect(got(a, 'labs:changed')).toEqual([{}]);
    expect(got(c, 'labs:changed')).toEqual([{}]);
    expect(got(a, 'terminal:exit')).toEqual([{ id, exitCode: -1 }]);
    expect(await hub.handle(a, 'members:me', [])).toMatchObject({ labId: 'local' });
    await hub.handle(a, 'profiles:load', []);
    expect(local.chans()).toEqual(['profiles:load']);
    expect(await hub.handle(a, 'terminal:input', [{ id, data: 'x' }])).toBe(false);
    await expect(hub.handle(a, 'labs:select', [{ id: B }])).rejects.toThrow(`No lab with id "${B}".`);
  });

  test('labs:remove ends terminals on that lab even if the link reported nothing', async () => {
    const a = page('alice@x.com', 'c1');
    await hub.handle(a, 'labs:select', [{ id: B }]);
    const { id } = await hub.handle(a, 'terminal:create', [{}]);
    await hub.handle(page('boss@x.com', 'c3'), 'labs:remove', [{ id: B }]);
    expect(got(a, 'terminal:exit')).toEqual([{ id, exitCode: -1 }]);
    expect(await hub.handle(a, 'terminal:input', [{ id, data: 'x' }])).toBe(false);
    expect(labB.chans()).toEqual(['terminal:create']);
  });
});

describe('members:* and lab:* use the selected lab', () => {
  test('a lab admin manages that lab; lab:info and lab:rename act on the selected lab', async () => {
    const bob = page('bob@y.com', 'c1');
    const a = page('alice@x.com', 'c2');
    const c = page('carol@x.com', 'c3');
    await hub.handle(a, 'labs:select', [{ id: B }]);
    expect(await hub.handle(bob, 'members:add', ['dan@q.com'])).toBe(true);
    expect(labs.members(B).isMember('dan@q.com')).toBe(true);
    expect(labs.members('local').isMember('dan@q.com')).toBe(false);
    expect((await hub.handle(bob, 'members:list', [])).members.map((m) => m.email)).toContain('dan@q.com');
    await expect(hub.handle(a, 'members:add', ['x@q.com'])).rejects.toThrow('Only a lab admin can manage members.');
    expect(await hub.handle(bob, 'lab:info', [])).toEqual({ name: 'Bench B', admin: true });
    expect(await hub.handle(a, 'lab:info', [])).toEqual({ name: 'Bench B', admin: false });
    expect(await hub.handle(bob, 'lab:rename', ['Bench Two'])).toBe('Bench Two');
    expect(labs.get(B).name).toBe('Bench Two');
    expect(got(a, 'lab:changed')).toEqual([{ name: 'Bench Two' }]);
    expect(got(c, 'lab:changed')).toEqual([]);
    expect(got(c, 'labs:changed')).toEqual([{}]);
  });
});

describe('leaving', () => {
  test('close(c) closes the conn on every link it used, and only those', async () => {
    const a = page('alice@x.com', 'c1');
    await hub.handle(a, 'terminal:create', [{}]);
    await hub.handle(a, 'labs:select', [{ id: B }]);
    await hub.handle(a, 'profiles:load', []);
    const c = page('carol@x.com', 'c2');
    await hub.handle(c, 'settings:load', []);
    hub.close(a);
    hub.close(c);
    expect(local.closed).toEqual(['c1']);
    expect(labB.closed).toEqual(['c1']);
    local.emit('c1', 'terminal:data', { id: 1, data: 'after close' });
    expect(got(a, 'terminal:data')).toEqual([]);
  });

  test('dropPerson moves that person off the lab, ends their ids there, and tells them', async () => {
    const a = page('alice@x.com', 'c1');
    const c = page('carol@x.com', 'c2');
    const aOnLocal = page('alice@x.com', 'c4');
    await hub.handle(aOnLocal, 'renderer:ready', []);
    await hub.handle(a, 'labs:select', [{ id: B }]);
    const { id } = await hub.handle(a, 'terminal:create', [{}]);
    labs.members(B).remove('bob@y.com', 'alice@x.com');
    hub.dropPerson(B, 'Alice@X.com');
    expect(got(a, 'terminal:exit')).toEqual([{ id, exitCode: -1 }]);
    expect(got(a, 'labs:changed')).toEqual([{}]);
    expect(got(aOnLocal, 'labs:changed')).toEqual([{}]); // her other page, on another lab, is told too
    expect(got(c, 'labs:changed')).toEqual([]);
    expect(await hub.handle(a, 'members:me', [])).toMatchObject({ labId: 'local' });
    expect(await hub.handle(aOnLocal, 'members:me', [])).toMatchObject({ labId: 'local' });
    labB.emit('c1', 'terminal:data', { id: 1, data: 'late' });
    expect(got(a, 'terminal:data')).toEqual([]);
    expect(await hub.handle(a, 'terminal:input', [{ id, data: 'x' }])).toBe(false);
  });
});

describe('an open reply and the frames after it in the same socket read', () => {
  const VALUES = {
    'terminal:create': { id: 7, debugCmd: null, authPending: true },
    'serial:connect': { id: 'serial-4' },
    'terminal:adopt': { success: true, lostOutput: false, authPending: false },
  };
  /**
   * What a remote link does when ws emits several frames from one read: the
   * reply settles (onOpened, then resolve: microtasks only) and the frames that
   * followed it are delivered in the same tick, before any await resumes.
   */
  function sameTick(link, after) {
    const base = link.call;
    link.call = (connId, email, ch, args, as, onOpened) => {
      if (!after[ch]) return base(connId, email, ch, args, as, onOpened);
      link.calls.push({ connId, email, ch, args, as });
      if (onOpened) onOpened(VALUES[ch]);
      const reply = Promise.resolve(VALUES[ch]);
      for (const [evCh, p] of after[ch]) link.emit(connId, evCh, p);
      return reply;
    };
  }

  test('the new id is mapped before the next frame: terminal:auth, terminal:data and serial:data reach the page', async () => {
    sameTick(labB, {
      'terminal:create': [['terminal:auth', { id: 7, pending: true }], ['terminal:data', { id: 7, data: 'password: ' }]],
      'serial:connect': [['serial:data', { id: 'serial-4', data: 'U-Boot' }]],
    });
    const a = page('alice@x.com', 'c1');
    await hub.handle(a, 'labs:select', [{ id: B }]);
    const t = await hub.handle(a, 'terminal:create', [{ profileId: 'p1' }]);
    const s = await hub.handle(a, 'serial:connect', [{ profileId: 'p1' }]);
    expect(t).toEqual({ id: 1, debugCmd: null, authPending: true });
    expect(s).toEqual({ id: 'serial-2' });
    expect(got(a, 'terminal:auth')).toEqual([{ id: 1, pending: true }]);
    expect(got(a, 'terminal:data')).toEqual([{ id: 1, data: 'password: ' }]);
    expect(got(a, 'serial:data')).toEqual([{ id: 'serial-2', data: 'U-Boot' }]);
  });

  test('adopt: output the lab replays with the reply reaches the page under its id', async () => {
    sameTick(labB, {
      'terminal:create': [],
      'terminal:adopt': [['terminal:data', { id: 7, data: 'held while torn off' }]],
    });
    const a = page('alice@x.com', 'c1');
    await hub.handle(a, 'labs:select', [{ id: B }]);
    const t = await hub.handle(a, 'terminal:create', [{ profileId: 'p1' }]);
    expect(await hub.handle(a, 'terminal:adopt', [t.id])).toMatchObject({ success: true });
    expect(labB.calls.find((x) => x.ch === 'terminal:adopt').args).toEqual([7]);
    expect(got(a, 'terminal:data')).toEqual([{ id: t.id, data: 'held while torn off' }]);
  });
});
