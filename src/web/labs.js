'use strict';
/**
 * The hub's registry of labs (multi-lab Phase 2). The hub's own devices are the
 * fixed lab "local"; every other lab is a remote lab that dials in with a key.
 *
 *  - Only a hub admin (ADMIN_EMAILS) creates, rotates the key of, or removes a
 *    remote lab. "local" cannot be removed.
 *  - A lab key is 32 random bytes (base64url), shown once. Only sha256(key) is
 *    stored, and it is compared with timingSafeEqual.
 *  - A lab id is 8 random characters from a-z2-7. The local lab's id is "local".
 *  - Each remote lab has its own member list, <base>/shared/labs/<id>/members.json
 *    (see members.js). Hub admins are admins in every lab.
 *  - A lab admin may rename their lab.
 *
 * Kept in <base>/shared/labs.json (0600), written atomically:
 *   { labs: { id: { name, owner, keyHash, createdBy, createdAt, lastSeen } } }
 * Re-read on every call, so edits made outside the hub are seen. A file that
 * cannot be read fails closed: no remote labs (and so no valid keys), and the
 * error is logged. Nothing here ever returns or logs a key or a key hash.
 */

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { createMembers, identity } = require('./members');
const { cleanName } = require('./lab');

const LOCAL = 'local';
const ID_RE = /^[a-z2-7]{8}$/;
const ID_CHARS = 'abcdefghijklmnopqrstuvwxyz234567';
const lower = (s) => String(s ?? '').trim().toLowerCase();
const sha256 = (s) => crypto.createHash('sha256').update(s).digest();
const randomId = () => Array.from(crypto.randomBytes(8), (b) => ID_CHARS[b % 32]).join('');
const newKey = () => crypto.randomBytes(32).toString('base64url');

/**
 * @param {{dataDir: string, hubAdmins?: string[], localLab: object, localMembers: object,
 *   now?: () => number, log?: (...a: any[]) => void,
 *   onRemovedMember?: (labId: string, email: string) => void}} opts
 */
function createLabs({ dataDir, hubAdmins = [], localLab, localMembers, now = Date.now, log = () => {}, onRemovedMember = () => {} }) {
  const file = path.join(dataDir, 'shared', 'labs.json');
  const labDir = (id) => path.join(dataDir, 'shared', 'labs', id);
  const hub = new Set(hubAdmins.map(lower).filter(Boolean));
  const cache = new Map();

  /** The whole stored map, or null when the file exists but cannot be read. */
  const readRaw = () => {
    if (!fs.existsSync(file)) return {};
    try {
      const d = JSON.parse(fs.readFileSync(file, 'utf8'));
      return { ...(d && typeof d.labs === 'object' && d.labs) };
    } catch (e) {
      // Not e.message: a parse error can quote the file, key hashes included.
      log(`Cannot read the lab list ${file} (${e.name}). No remote labs until it is fixed.`);
      return null;
    }
  };
  /** Reads fail closed: unreadable means no remote labs. Only well-formed ids count. */
  const read = () => {
    const raw = readRaw() || {};
    return Object.fromEntries(Object.entries(raw).filter(([id, e]) => ID_RE.test(id) && e && typeof e === 'object'));
  };
  /** Writes refuse to run over a file we could not read, so nothing is lost. */
  const readForWrite = () => {
    const raw = readRaw();
    if (raw === null) throw new Error(`Cannot read the lab list (${file}); fix or remove it first.`);
    return raw;
  };
  const find = (id) => {
    if (typeof id !== 'string' || !ID_RE.test(id)) return null;
    const all = read();
    return Object.hasOwn(all, id) ? all[id] : null;
  };
  const write = (all) => {
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ labs: all }, null, 2), { mode: 0o600 });
    fs.renameSync(tmp, file);
  };
  const stamp = () => new Date(now()).toISOString();
  const noLab = (id) => new Error(`No lab with id "${id}".`);
  const needHub = (actor) => {
    if (!hub.has(lower(actor))) throw new Error('Only a hub admin can manage labs.');
  };
  const entry = (id) => {
    const e = find(id);
    if (!e) throw noLab(id);
    return e;
  };

  const members = (id) => {
    if (id === LOCAL) return localMembers;
    if (!find(id)) throw noLab(id);
    if (!cache.has(id)) {
      cache.set(id, createMembers(path.join(labDir(id), 'members.json'), {
        hubAdmins, now, onRemoved: (email) => onRemovedMember(id, email),
      }));
    }
    return cache.get(id);
  };

  const publicView = (id, e) => ({
    id, name: e.name, owner: e.owner || null, remote: true,
    createdBy: e.createdBy || null, createdAt: e.createdAt || null, lastSeen: e.lastSeen || null,
  });

  const get = (id) => {
    if (id === LOCAL) {
      return { id: LOCAL, name: localLab.name(), owner: null, remote: false, createdBy: null, createdAt: null, lastSeen: null };
    }
    const e = find(id);
    return e ? publicView(id, e) : null;
  };

  const ids = () => [LOCAL, ...Object.keys(read())];

  const labsFor = (email) => ids().flatMap((id) => {
    const m = members(id);
    return m.isMember(email) ? [{ id, name: get(id).name, admin: m.isAdmin(email) }] : [];
  });

  const create = (actor, { name, owner }) => {
    needHub(actor);
    const clean = cleanName(name);
    const ownerEmail = identity(owner);
    const all = readForWrite();
    let id = randomId();
    while (Object.hasOwn(all, id)) id = randomId();
    const key = newKey();
    write({
      ...all,
      [id]: { name: clean, owner: ownerEmail, keyHash: sha256(key).toString('hex'), createdBy: lower(actor), createdAt: stamp(), lastSeen: null },
    });
    const m = members(id);
    if (!m.isMember(ownerEmail)) m.add(actor, ownerEmail, 'admin');
    return { id, key };
  };

  const verifyKey = (key) => {
    const given = sha256(String(key ?? ''));
    let found = null;
    for (const [id, e] of Object.entries(read())) {
      const stored = Buffer.from(String(e.keyHash || ''), 'hex');
      if (stored.length === given.length && crypto.timingSafeEqual(stored, given)) found = id;
    }
    return found;
  };

  const rotateKey = (actor, id) => {
    needHub(actor);
    const e = entry(id);
    const key = newKey();
    write({ ...readForWrite(), [id]: { ...e, keyHash: sha256(key).toString('hex') } });
    return { key };
  };

  const remove = (actor, id) => {
    needHub(actor);
    if (id === LOCAL) throw new Error(`${localLab.name()} is this hub; it cannot be removed.`);
    entry(id);
    const { [id]: _gone, ...rest } = readForWrite();
    write(rest);
    cache.delete(id);
    fs.rmSync(labDir(id), { recursive: true, force: true });
    return true;
  };

  const rename = (actor, id, name) => {
    if (id === LOCAL) return localLab.rename(actor, name);
    const e = entry(id);
    if (!members(id).isAdmin(actor)) throw new Error('Only an admin can rename the lab.');
    const clean = cleanName(name);
    write({ ...readForWrite(), [id]: { ...e, name: clean } });
    return clean;
  };

  const touch = (id) => {
    const e = find(id);
    if (e) write({ ...readForWrite(), [id]: { ...e, lastSeen: stamp() } });
  };

  return { ids, get, members, labsFor, create, verifyKey, rotateKey, remove, rename, touch };
}

module.exports = { createLabs, LOCAL };
