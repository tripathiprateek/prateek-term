'use strict';
/**
 * Who belongs to the lab, and as what (option B: Cloudflare Access proves who
 * someone is; this list decides what they may do).
 *
 *  - Hub admins: ADMIN_EMAILS on the server. Always admins; not stored here and
 *    not removable from the page.
 *  - Lab admins (role "admin"): add/remove members, change roles, approve or
 *    decline requests, rename the lab, release any reservation.
 *  - Members (role "member"): use the lab.
 *  - Anyone else signed in: may see who they are and request access, nothing more.
 *
 * Kept in <base>/shared/members.json (0600):
 *   { members: { email: { role, addedBy, addedAt } }, requests: { email: { at } } }
 * Read once at start; the server is the only writer. A file that exists but
 * cannot be read stops the server (fail closed) rather than starting empty.
 */

const fs = require('fs');
const path = require('path');

const ROLES = new Set(['member', 'admin']);
const MAX_REQUESTS = 100;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const SERVICE_RE = /^service:[A-Za-z0-9._-]{1,128}$/;
const lower = (s) => String(s ?? '').trim().toLowerCase();

function identity(raw) {
  const e = lower(raw);
  if (e.length > 254 || !(EMAIL_RE.test(e) || SERVICE_RE.test(e))) {
    throw new Error(`${JSON.stringify(String(raw ?? ''))} is not an email address (or a service:<id> token).`);
  }
  return e;
}

/**
 * @param {string} file
 * @param {{hubAdmins?: string[], now?: () => number, onRemoved?: (email: string) => void}} [opts]
 */
function createMembers(file, { hubAdmins = [], now = Date.now, onRemoved = () => {} } = {}) {
  const hub = new Set(hubAdmins.map(lower).filter(Boolean));
  let data = { members: {}, requests: {} };
  if (fs.existsSync(file)) {
    try {
      const d = JSON.parse(fs.readFileSync(file, 'utf8'));
      data = { members: { ...(d && d.members) }, requests: { ...(d && d.requests) } };
    } catch (e) {
      throw new Error(`Cannot read the member list ${file}: ${e.message}. Fix or remove it.`);
    }
  }

  const save = () => {
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2), { mode: 0o600 });
    fs.renameSync(tmp, file);
  };
  const stamp = () => new Date(now()).toISOString();
  const without = (obj, key) => Object.fromEntries(Object.entries(obj).filter(([k]) => k !== key));

  const isHubAdmin = (email) => hub.has(lower(email));
  const roleOf = (email) => (isHubAdmin(email) ? 'admin' : (data.members[lower(email)] || {}).role || null);
  const isMember = (email) => roleOf(email) !== null;
  const isAdmin = (email) => roleOf(email) === 'admin';

  const needAdmin = (actor) => {
    if (!isAdmin(actor)) throw new Error('Only a lab admin can manage members.');
  };
  const needNotHub = (email) => {
    if (hub.has(email)) throw new Error(`${email} is a hub admin (ADMIN_EMAILS on the server); change it there.`);
  };
  /** Refuse a change that would leave the lab with no admin at all. */
  const keepAnAdmin = (email) => {
    if (hub.size) return;
    const others = Object.entries(data.members).filter(([e, m]) => e !== email && m.role === 'admin');
    if (!others.length) throw new Error('Keep at least one admin in the lab.');
  };

  return {
    isHubAdmin,
    isMember,
    isAdmin,

    me(email) {
      const e = lower(email);
      return { email: e, member: isMember(e), admin: isAdmin(e), hubAdmin: isHubAdmin(e), requested: !!data.requests[e] };
    },

    /** Members (hub admins included) and pending requests, for admins. */
    list(actor) {
      needAdmin(actor);
      const stored = Object.entries(data.members)
        .filter(([e]) => !hub.has(e))
        .map(([e, m]) => ({ email: e, role: m.role, hubAdmin: false, addedBy: m.addedBy || null, addedAt: m.addedAt || null }));
      const hubs = [...hub].map((e) => ({ email: e, role: 'admin', hubAdmin: true, addedBy: 'ADMIN_EMAILS', addedAt: null }));
      return {
        members: [...stored, ...hubs].sort((a, b) => a.email.localeCompare(b.email)),
        requests: Object.entries(data.requests).map(([e, r]) => ({ email: e, at: r.at })).sort((a, b) => a.at.localeCompare(b.at)),
      };
    },

    /** Add a member (also approves their request, if any). */
    add(actor, rawEmail, role = 'member') {
      needAdmin(actor);
      const e = identity(rawEmail);
      if (!ROLES.has(role)) throw new Error('A role is member or admin.');
      if (isMember(e)) throw new Error(`${e} is already a member.`);
      data = {
        members: { ...data.members, [e]: { role, addedBy: lower(actor), addedAt: stamp() } },
        requests: without(data.requests, e),
      };
      save();
      return true;
    },

    setRole(actor, rawEmail, role) {
      needAdmin(actor);
      const e = lower(rawEmail);
      if (!ROLES.has(role)) throw new Error('A role is member or admin.');
      needNotHub(e);
      const m = data.members[e];
      if (!m) throw new Error(`${e} is not a member.`);
      if (m.role === 'admin' && role !== 'admin') keepAnAdmin(e);
      data = { ...data, members: { ...data.members, [e]: { ...m, role } } };
      save();
      return true;
    },

    /** Remove a member; the server then closes what they had open (onRemoved). */
    remove(actor, rawEmail) {
      needAdmin(actor);
      const e = lower(rawEmail);
      needNotHub(e);
      const m = data.members[e];
      if (!m) return false;
      if (m.role === 'admin') keepAnAdmin(e);
      data = { ...data, members: without(data.members, e) };
      save();
      onRemoved(e);
      return true;
    },

    /** A signed-in non-member asks to join. Repeating it changes nothing. */
    request(email) {
      const e = identity(email);
      if (isMember(e)) throw new Error('You are already a member.');
      if (data.requests[e]) return true;
      if (Object.keys(data.requests).length >= MAX_REQUESTS) {
        throw new Error('Too many pending requests; ask a lab admin directly.');
      }
      data = { ...data, requests: { ...data.requests, [e]: { at: stamp() } } };
      save();
      return true;
    },

    decline(actor, rawEmail) {
      needAdmin(actor);
      const e = lower(rawEmail);
      if (!data.requests[e]) return false;
      data = { ...data, requests: without(data.requests, e) };
      save();
      return true;
    },
  };
}

module.exports = { createMembers, identity, MAX_REQUESTS };
