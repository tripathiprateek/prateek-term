/**
 * The hub's registry of labs: "local" (this hub) plus remote labs that dial in
 * with a key. Only the key's hash is stored; each remote lab has its own members.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createMembers } = require('../../src/web/members');
const { createLab } = require('../../src/web/lab');
const { createLabs } = require('../../src/web/labs');

let dir; let labs; let log; let removed;
const HUB = ['boss@x.com'];
const labsFile = () => path.join(dir, 'shared', 'labs.json');

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'web-labs-'));
  log = jest.fn();
  removed = [];
  const localMembers = createMembers(path.join(dir, 'shared', 'members.json'), { hubAdmins: HUB });
  const localLab = createLab(path.join(dir, 'shared', 'lab.json'), {
    defaultName: "Prateek's Lab", isAdmin: (e) => localMembers.isAdmin(e),
  });
  labs = createLabs({
    dataDir: dir, hubAdmins: HUB, localLab, localMembers, log,
    onRemovedMember: (id, email) => removed.push([id, email]),
  });
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

test('create returns a key once; only its hash is stored, file is 0600', () => {
  const { id, key } = labs.create('boss@x.com', { name: "Bob's Bench", owner: 'bob@y.com' });
  expect(id).toMatch(/^[a-z2-7]{8}$/);
  expect(key).toMatch(/^[A-Za-z0-9_-]{43}$/);
  const raw = fs.readFileSync(labsFile(), 'utf8');
  expect(raw).not.toContain(key);
  if (process.platform !== 'win32') expect(fs.statSync(labsFile()).mode & 0o777).toBe(0o600); // Windows has no POSIX modes
  expect(labs.verifyKey(key)).toBe(id);
  expect(labs.verifyKey('nope')).toBe(null);
  expect(labs.get(id)).not.toHaveProperty('keyHash');
  expect(labs.get(id)).toMatchObject({ id, name: "Bob's Bench", owner: 'bob@y.com', remote: true, createdBy: 'boss@x.com', lastSeen: null });
});

test('the owner is admin of the new lab; others see only their labs; hub admins see all', () => {
  const { id } = labs.create('boss@x.com', { name: 'B', owner: 'bob@y.com' });
  expect(labs.labsFor('bob@y.com')).toEqual([{ id, name: 'B', admin: true }]);
  expect(labs.labsFor('eve@z.com')).toEqual([]);
  expect(labs.labsFor('boss@x.com').map((l) => l.id)).toEqual(['local', id]);
  expect(labs.ids()).toEqual(['local', id]);
});

test('only hub admins create, rotate, remove; local cannot be removed', () => {
  expect(() => labs.create('bob@y.com', { name: 'B', owner: 'bob@y.com' })).toThrow('Only a hub admin can manage labs.');
  const { id } = labs.create('boss@x.com', { name: 'B', owner: 'bob@y.com' });
  expect(() => labs.rotateKey('bob@y.com', id)).toThrow('Only a hub admin can manage labs.');
  expect(() => labs.remove('bob@y.com', id)).toThrow('Only a hub admin can manage labs.');
  expect(() => labs.remove('boss@x.com', 'local')).toThrow("Prateek's Lab is this hub; it cannot be removed.");
  expect(() => labs.rotateKey('boss@x.com', 'zzzzzzzz')).toThrow('No lab with id "zzzzzzzz".');
});

test('rotateKey invalidates the old key; remove deletes entry and members file', () => {
  const { id, key } = labs.create('boss@x.com', { name: 'B', owner: 'bob@y.com' });
  const { key: k2 } = labs.rotateKey('boss@x.com', id);
  expect(labs.verifyKey(key)).toBe(null);
  expect(labs.verifyKey(k2)).toBe(id);
  expect(fs.existsSync(path.join(dir, 'shared', 'labs', id, 'members.json'))).toBe(true);
  expect(labs.remove('boss@x.com', id)).toBe(true);
  expect(labs.get(id)).toBe(null);
  expect(fs.existsSync(path.join(dir, 'shared', 'labs', id))).toBe(false);
});

test('unreadable labs.json fails closed (no labs, error logged), never throws on read', () => {
  fs.mkdirSync(path.dirname(labsFile()), { recursive: true });
  fs.writeFileSync(labsFile(), '{garbage');
  expect(labs.ids()).toEqual(['local']);
  expect(labs.get('abcdefgh')).toBe(null);
  expect(labs.verifyKey('anything')).toBe(null);
  expect(log).toHaveBeenCalled();
  expect(log.mock.calls[0].join(' ')).toMatch(/labs\.json/);
});

test('local resolves to the hub lab and its members', () => {
  expect(labs.get('local')).toMatchObject({ id: 'local', name: "Prateek's Lab", remote: false });
  expect(labs.members('local').isAdmin('boss@x.com')).toBe(true);
  expect(labs.get('nosuchid')).toBe(null);
});

test('rename: local delegates to the lab; remote needs a lab admin; names are cleaned', () => {
  const { id } = labs.create('boss@x.com', { name: 'B', owner: 'bob@y.com' });
  expect(labs.rename('boss@x.com', 'local', '  New   Name ')).toBe('New Name');
  expect(labs.get('local').name).toBe('New Name');
  expect(labs.rename('bob@y.com', id, ' Bench  2 ')).toBe('Bench 2');
  expect(labs.get(id).name).toBe('Bench 2');
  expect(() => labs.rename('eve@z.com', id, 'X')).toThrow();
  expect(() => labs.rename('bob@y.com', id, 'x'.repeat(61))).toThrow(/1 to 60/);
  expect(() => labs.rename('bob@y.com', 'zzzzzzzz', 'X')).toThrow('No lab with id "zzzzzzzz".');
});

test('hub admins can rename any remote lab; hub admin owner is not re-added', () => {
  const { id } = labs.create('boss@x.com', { name: 'B', owner: 'boss@x.com' });
  expect(labs.rename('boss@x.com', id, 'C')).toBe('C');
});

test('removing a member of a remote lab reports (labId, email)', () => {
  const { id } = labs.create('boss@x.com', { name: 'B', owner: 'bob@y.com' });
  labs.members(id).add('bob@y.com', 'amy@y.com');
  labs.members(id).remove('bob@y.com', 'amy@y.com');
  expect(removed).toEqual([[id, 'amy@y.com']]);
  expect(labs.members(id)).toBe(labs.members(id));
});

test('touch records lastSeen; edits made outside the hub are seen', () => {
  const { id } = labs.create('boss@x.com', { name: 'B', owner: 'bob@y.com' });
  labs.touch(id);
  expect(typeof labs.get(id).lastSeen).toBe('string');
  const d = JSON.parse(fs.readFileSync(labsFile(), 'utf8'));
  delete d.labs[id];
  fs.writeFileSync(labsFile(), JSON.stringify(d));
  expect(labs.get(id)).toBe(null);
  labs.touch(id); // unknown id: no throw
});

describe('hardening', () => {
  test('a corrupt labs.json is never overwritten by a mutating call', () => {
    fs.mkdirSync(path.dirname(labsFile()), { recursive: true });
    fs.writeFileSync(labsFile(), '{garbage');
    expect(() => labs.create('boss@x.com', { name: 'B', owner: 'bob@y.com' })).toThrow(/Cannot read the lab list .*fix or remove it first/);
    expect(fs.readFileSync(labsFile(), 'utf8')).toBe('{garbage');
    expect(() => labs.touch('abcdefgh')).not.toThrow(); // unknown id: nothing to write
  });

  test('the parse error is logged without its text (no file contents)', () => {
    fs.mkdirSync(path.dirname(labsFile()), { recursive: true });
    fs.writeFileSync(labsFile(), '{"keyHash": SECRETHASH');
    labs.ids();
    const text = log.mock.calls.flat().join(' ');
    expect(text).toContain('labs.json');
    expect(text).not.toContain('SECRETHASH');
  });

  test('object-prototype names are not labs', () => {
    expect(labs.get('constructor')).toBe(null);
    expect(() => labs.members('__proto__')).toThrow(/No lab with id/);
    expect(() => labs.remove('boss@x.com', 'toString')).toThrow(/No lab with id/);
    expect(() => labs.rotateKey('boss@x.com', '__proto__')).toThrow(/No lab with id/);
  });

  test('a hand-edited id that is not 8 chars of a-z2-7 is ignored and never reaches the filesystem', () => {
    const victim = path.join(dir, 'shared', 'x');
    fs.mkdirSync(victim, { recursive: true });
    fs.writeFileSync(path.join(victim, 'keep'), 'k');
    fs.writeFileSync(labsFile(), JSON.stringify({ labs: { '../x': { name: 'Evil', keyHash: 'aa' } } }));
    expect(labs.ids()).toEqual(['local']);
    expect(() => labs.remove('boss@x.com', '../x')).toThrow(/No lab with id/);
    expect(fs.existsSync(path.join(victim, 'keep'))).toBe(true);
  });

  test('a bad owner is refused before anything is written', () => {
    expect(() => labs.create('boss@x.com', { name: 'B', owner: 'not-an-email' })).toThrow(/not an email/);
    expect(fs.existsSync(labsFile())).toBe(false);
    expect(labs.ids()).toEqual(['local']);
  });
});
