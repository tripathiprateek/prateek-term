/**
 * The hub's MCP router: one agent shape in front of every lab. Fake links
 * record what each lab was asked; labs and the user store are real.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createMembers } = require('../../src/web/members');
const { createLab } = require('../../src/web/lab');
const { createLabs } = require('../../src/web/labs');
const { createUserStore } = require('../../src/web/user-store');
const { TOOLS, MAX_SESSIONS } = require('../../src/web/agent');
const { createHubAgent } = require('../../src/web/hub-agent');

const HUB = ['boss@x.com'];
let dir; let labs; let store; let links; let hub; let bobId; let cal;

/** A lab as the hub sees it: canned agent.js-format answers, every call recorded. */
function fakeLink({ profiles = [], sessions = [], online = true, hang = false, count } = {}) {
  const link = {
    isOnline: online, calls: [], dropped: [],
    online: () => link.isOnline,
    dropPerson: (e) => link.dropped.push(e),
    agentCall: async (as, tool, args, timeoutMs) => {
      link.calls.push({ as, tool, args, timeoutMs });
      if (!link.isOnline) throw new Error('Lab went offline.');
      if (link.hang || hang) return wedged(timeoutMs);
      if (tool === '__profile_names') return profiles;
      if (tool === '__session_count') return count !== undefined ? count : sessions.length;
      if (tool === 'list_profiles') return `Lab: whatever\nProfiles with AI access:\n${profiles.map((p) => `• ${p} [ssh]`).join('\n')}`;
      if (tool === 'list_sessions') return sessions.length ? JSON.stringify(sessions, null, 2) : 'No active sessions.';
      return `ok:${tool}`;
    },
  };
  return link;
}
/** A wedged lab: never answers, so the call ends only by its timeout (here: at once, as the remote link would after timeoutMs). */
function wedged(timeoutMs) {
  if (!Number.isFinite(timeoutMs)) return new Promise(() => {});
  return Promise.reject(Object.assign(new Error('Lab did not answer.'), { timedOut: true }));
}
const sess = (prefix, n) => Array.from({ length: n }, (_, i) => ({ id: `${prefix}:${i + 1}`, profile: 'p', host: null, state: 'idle' }));

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'web-hub-agent-'));
  const localMembers = createMembers(path.join(dir, 'shared', 'members.json'), { hubAdmins: HUB });
  const localLab = createLab(path.join(dir, 'shared', 'lab.json'), { defaultName: "Prateek's Lab", isAdmin: (e) => localMembers.isAdmin(e) });
  labs = createLabs({ dataDir: dir, hubAdmins: HUB, localLab, localMembers });
  store = createUserStore(dir, { sharedProfiles: true });
  bobId = labs.create('boss@x.com', { name: "Bob's Bench", owner: 'bob@y.com' }).id;
  localMembers.add('boss@x.com', 'alice@x.com', 'member');
  labs.members(bobId).add('bob@y.com', 'alice@x.com', 'member');
  links = new Map([['local', fakeLink({ profiles: ['NTC'] })], [bobId, fakeLink({ profiles: ['Rack'] })]]);
  cal = [];
  hub = createHubAgent({ labs, links, store, log: (m) => cal.push(m) });
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

test('exposes the same tools as agent.js', () => {
  expect(hub.tools).toBe(TOOLS);
});

test('ambiguous profile without lab names both labs; lab picks one', async () => {
  links = new Map([['local', fakeLink({ profiles: ['NTC'] })], [bobId, fakeLink({ profiles: ['NTC'] })]]);
  hub = createHubAgent({ labs, links, store });
  await expect(hub.call('alice@x.com', 'connect', { profileName: 'NTC' }))
    .rejects.toThrow(`Profile "NTC" is in more than one lab: Prateek's Lab, Bob's Bench. Give lab.`);
  expect(links.get('local').calls.filter((c) => c.tool === 'connect')).toHaveLength(0);
  await hub.call('alice@x.com', 'connect', { profileName: 'NTC', lab: 'LOCAL' });
  expect(links.get('local').calls.at(-1)).toMatchObject({ tool: 'connect' });
});

test('profile in exactly one lab routes there; none gives the no-profile text', async () => {
  expect(await hub.call('alice@x.com', 'connect', { profileName: 'Rack' })).toBe('ok:connect');
  expect(links.get(bobId).calls.at(-1)).toMatchObject({ tool: 'connect', args: { profileName: 'Rack' } });
  await expect(hub.call('alice@x.com', 'reserve_device', { profileName: 'Nope' }))
    .rejects.toThrow('No profile named "Nope" in your labs. Use list_profiles.');
});

test('lab:"BOB\'S bench" matches case-insensitively and is not forwarded; unknown lab lists my labs', async () => {
  await hub.call('alice@x.com', 'release_device', { profileName: 'Rack', lab: "BOB'S bench" });
  const c = links.get(bobId).calls.at(-1);
  expect(c.tool).toBe('release_device');
  expect(c.args).toEqual({ profileName: 'Rack' });
  await hub.call('alice@x.com', 'connect', { profileName: 'Rack', lab: bobId });
  await expect(hub.call('alice@x.com', 'connect', { profileName: 'Rack', lab: 'Mars' }))
    .rejects.toThrow(`No lab named "Mars". Your labs: Prateek's Lab, Bob's Bench`);
});

test('session id <labId>:3 routes to that lab unchanged; bare "3" routes to local', async () => {
  await hub.call('alice@x.com', 'run_command', { session_id: `${bobId}:3`, command: 'ls' });
  expect(links.get(bobId).calls.at(-1)).toMatchObject({ tool: 'run_command', args: { session_id: `${bobId}:3`, command: 'ls' } });
  await hub.call('alice@x.com', 'read_output', { session_id: '3' });
  expect(links.get('local').calls.at(-1)).toMatchObject({ tool: 'read_output', args: { session_id: '3' } });
  await hub.call('alice@x.com', 'disconnect', { session_id: 'local:2' });
  expect(links.get('local').calls.at(-1).args.session_id).toBe('local:2');
});

test('a session id of an unknown lab, or a lab the person is not in, is "not found" and reveals nothing', async () => {
  const carol = labs.create('boss@x.com', { name: 'Carol', owner: 'carol@y.com' }).id;
  links.set(carol, fakeLink());
  for (const id of [`${carol}:1`, 'zzzzzzzz:1']) {
    await expect(hub.call('alice@x.com', 'get_status', { session_id: id }))
      .rejects.toThrow(`Session "${id}" not found. Use list_sessions.`);
  }
  expect(links.get(carol).calls).toHaveLength(0);
});

test('offline lab: "offline since" in list_profiles, its tools fail with the link error, lookups skip it', async () => {
  links.get(bobId).isOnline = false;
  const iso = '2026-12-01T10:00:00.000Z';
  jest.spyOn(labs, 'get').mockImplementation((id) => ({ id, name: id === 'local' ? "Prateek's Lab" : "Bob's Bench", lastSeen: id === 'local' ? null : iso }));
  const out = await hub.call('alice@x.com', 'list_profiles', {});
  expect(out).toContain(`Lab: Bob's Bench (offline since ${iso})`);
  expect(out).toContain("Lab: Prateek's Lab (online)\nProfiles with AI access:\n• NTC [ssh]");
  expect(out).not.toMatch(/Lab: whatever/);
  await expect(hub.call('alice@x.com', 'connect', { profileName: 'Rack', lab: "bob's bench" })).rejects.toThrow('Lab went offline.');
  await expect(hub.call('alice@x.com', 'connect', { profileName: 'Rack' }))
    .rejects.toThrow('Profile "Rack" was not found in your online labs. Offline: Bob\'s Bench.');
  expect(links.get(bobId).calls.filter((c) => c.tool === '__profile_names')).toHaveLength(0);
});

test('a lab that never connected shows "offline since never"', async () => {
  links.delete(bobId);
  expect(await hub.call('alice@x.com', 'list_profiles', {})).toContain("Lab: Bob's Bench (offline since never)");
});

test('list_sessions merges the labs\' JSON arrays and skips offline labs', async () => {
  links = new Map([['local', fakeLink({ sessions: sess('local', 2) })], [bobId, fakeLink({ sessions: sess(bobId, 1) })]]);
  hub = createHubAgent({ labs, links, store });
  const all = JSON.parse(await hub.call('alice@x.com', 'list_sessions', {}));
  expect(all.map((s) => s.id)).toEqual(['local:1', 'local:2', `${bobId}:1`]);
  links.get(bobId).isOnline = false;
  expect(JSON.parse(await hub.call('alice@x.com', 'list_sessions', {}))).toHaveLength(2);
  links.get('local').isOnline = false;
  expect(await hub.call('alice@x.com', 'list_sessions', {})).toBe('No active sessions.');
});

test('10 sessions across two labs block the 11th connect; 9 do not', async () => {
  links = new Map([['local', fakeLink({ profiles: ['NTC'], sessions: sess('local', 4) })], [bobId, fakeLink({ profiles: ['Rack'], sessions: sess(bobId, 6) })]]);
  hub = createHubAgent({ labs, links, store });
  await expect(hub.call('alice@x.com', 'connect', { profileName: 'NTC' }))
    .rejects.toThrow(`You already have ${MAX_SESSIONS} sessions open; disconnect one first.`);
  expect(links.get('local').calls.filter((c) => c.tool === 'connect')).toHaveLength(0);
  links = new Map([['local', fakeLink({ profiles: ['NTC'], sessions: sess('local', 4) })], [bobId, fakeLink({ sessions: sess(bobId, 5) })]]);
  hub = createHubAgent({ labs, links, store });
  expect(await hub.call('alice@x.com', 'connect', { profileName: 'NTC' })).toBe('ok:connect');
});

test('member of no lab: roll_call works, every other tool is refused', async () => {
  const rc = await hub.call('nobody@z.com', 'roll_call', {});
  expect(rc).toContain('Acting for: nobody@z.com');
  expect(rc).toContain('Open sessions: 0 of 10');
  for (const t of ['list_profiles', 'list_sessions', 'connect', 'run_command']) {
    await expect(hub.call('nobody@z.com', t, { session_id: '1' })).rejects.toThrow("You're not a member of any lab. Ask a lab admin to add nobody@z.com.");
  }
  expect(links.get('local').calls).toHaveLength(0);
});

test('roll_call lists each lab with state, role and profile count, then the session total', async () => {
  links = new Map([['local', fakeLink({ profiles: ['NTC', 'X'], sessions: sess('local', 1) })], [bobId, fakeLink({ profiles: ['Rack'], sessions: sess(bobId, 2) })]]);
  hub = createHubAgent({ labs, links, store });
  const rc = await hub.call('alice@x.com', 'roll_call', {});
  expect(rc.split('\n')).toEqual([
    'Acting for: alice@x.com',
    "Lab: Prateek's Lab — online — member — 2 profiles",
    "Lab: Bob's Bench — online — member — 1 profiles",
    'Open sessions: 3 of 10',
  ]);
  links.get(bobId).isOnline = false;
  expect(await hub.call('alice@x.com', 'roll_call', {})).toContain("Lab: Bob's Bench — offline — member");
});

test('a tool not in TOOLS, including internal __ names, is rejected before any routing', async () => {
  await expect(hub.call('alice@x.com', '__profile_names', {})).rejects.toThrow('Unknown tool: __profile_names');
  await expect(hub.call('alice@x.com', '__session_count', {})).rejects.toThrow('Unknown tool');
  await expect(hub.call('alice@x.com', 'rm_rf', {})).rejects.toThrow('Unknown tool: rm_rf');
  expect(links.get('local').calls).toHaveLength(0);
});

test('as is full on every agent call: email, admin per lab, localShell from the person\'s settings', async () => {
  await hub.call('alice@x.com', 'connect', { profileName: 'Rack' });
  expect(links.get(bobId).calls.every((c) => c.as.email === 'alice@x.com' && c.as.admin === false && c.as.localShell === true)).toBe(true);
  const before = links.get('local').calls.length;
  store.saveJSON('alice@x.com', 'settings', { webLocalShell: false });
  await hub.call('alice@x.com', 'list_sessions', {});
  const after = links.get('local').calls.slice(before);
  expect(after.length).toBeGreaterThan(0);
  expect(after.every((c) => c.as.localShell === false)).toBe(true);
  await hub.call('boss@x.com', 'connect', { protocol: 'local' });
  expect(links.get('local').calls.at(-1).as).toEqual({ email: 'boss@x.com', admin: true, localShell: true });
  expect(links.get('local').calls.every((c) => typeof c.as.localShell === 'boolean')).toBe(true);
});

test('connect protocol local goes to the local lab', async () => {
  await hub.call('alice@x.com', 'connect', { protocol: 'local' });
  expect(links.get('local').calls.at(-1)).toMatchObject({ tool: 'connect', args: { protocol: 'local' } });
});

test('the router is only {tools, call}: dropping people is per lab (hub.js), and there is nothing to close', () => {
  expect(Object.keys(hub).sort()).toEqual(['call', 'tools']);
  expect(cal.join('\n')).not.toMatch(/password|key/i);
});

describe('a slow or wedged lab does not stall the others', () => {
  test('profile lookups and session counts ask each lab with a 5 s cap; a lab that does not answer is skipped', async () => {
    links.get(bobId).hang = true;
    expect(await hub.call('alice@x.com', 'connect', { profileName: 'NTC' })).toBe('ok:connect');
    const internal = links.get(bobId).calls.filter((c) => c.tool.startsWith('__'));
    expect(internal.map((c) => c.tool).sort()).toEqual(['__profile_names', '__session_count']);
    expect(internal.every((c) => c.timeoutMs === 5000)).toBe(true);
    expect(links.get('local').calls.filter((c) => c.tool.startsWith('__')).every((c) => c.timeoutMs === 5000)).toBe(true);
  });

  test('a profile only a not-answering lab holds names that lab', async () => {
    links.get(bobId).hang = true;
    await expect(hub.call('alice@x.com', 'connect', { profileName: 'Rack' }))
      .rejects.toThrow('Profile "Rack" was not found in your online labs. Offline: Bob\'s Bench (not answering).');
    expect(links.get(bobId).calls.filter((c) => c.tool === 'connect')).toHaveLength(0);
  });

  test('list_profiles asks labs in parallel, each with the 5 s cap, and shows a wedged lab as not answering', async () => {
    let release;
    links.get('local').agentCall = (as, tool, args, timeoutMs) => {
      links.get('local').calls.push({ tool, timeoutMs });
      return new Promise((r) => { release = () => r('Profiles with AI access:\n• NTC [ssh]'); });
    };
    links.get(bobId).hang = true;
    const out = hub.call('alice@x.com', 'list_profiles', {});
    await new Promise((r) => setImmediate(r));
    expect(links.get(bobId).calls.map((c) => c.tool)).toEqual(['list_profiles']); // asked before local answered
    release();
    const text = await out;
    expect(text).toContain("Lab: Prateek's Lab (online)\nProfiles with AI access:\n• NTC [ssh]");
    expect(text).toContain("Lab: Bob's Bench (not answering)");
    expect(text.indexOf("Prateek's Lab")).toBeLessThan(text.indexOf("Bob's Bench"));
    expect([...links.get('local').calls, ...links.get(bobId).calls].every((c) => c.timeoutMs === 5000)).toBe(true);
  });

  test('roll_call shows a not-answering lab and still finishes', async () => {
    links.get(bobId).hang = true;
    const rc = await hub.call('alice@x.com', 'roll_call', {});
    expect(rc).toContain("Lab: Bob's Bench — not answering — member — ? profiles");
    expect(rc).toContain('Open sessions: 0 of 10');
  });

  test('each lab\'s session count is clamped to [0, MAX_SESSIONS]', async () => {
    links = new Map([['local', fakeLink({ profiles: ['NTC'], sessions: sess('local', 4) })], [bobId, fakeLink({ count: -100 })]]);
    hub = createHubAgent({ labs, links, store });
    expect(await hub.call('alice@x.com', 'roll_call', {})).toContain(`Open sessions: 4 of ${MAX_SESSIONS}`);
    links.set(bobId, fakeLink({ count: 1e9 }));
    expect(await hub.call('alice@x.com', 'roll_call', {})).toContain(`Open sessions: ${4 + MAX_SESSIONS} of ${MAX_SESSIONS}`);
    links.set(bobId, fakeLink({ count: 'lots' }));
    expect(await hub.call('alice@x.com', 'roll_call', {})).toContain(`Open sessions: 4 of ${MAX_SESSIONS}`);
  });

  test('no profile anywhere, every lab answering: today\'s text', async () => {
    await expect(hub.call('alice@x.com', 'connect', { profileName: 'Nope' }))
      .rejects.toThrow('No profile named "Nope" in your labs. Use list_profiles.');
  });
});
