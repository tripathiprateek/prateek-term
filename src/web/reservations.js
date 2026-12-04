'use strict';
/**
 * Device reservations for the shared lab (web server only). A person reserves a
 * profile (a device) for a while; until it is released or runs out, nobody else
 * may open a new connection to it — from the browser (rpc.js) or an agent
 * (agent.js). Sessions already open are left alone. No "shareable" mode, by
 * decision: a reservation is exclusive.
 *
 * The server clock decides expiry; expired entries are dropped when read. The
 * holder may extend (capped at MAX_MINUTES from now) or release; an admin
 * (ADMIN_EMAILS) may release anyone's. Kept in <base>/shared/reservations.json.
 */

const fs = require('fs');
const path = require('path');

const MAX_MINUTES = 8 * 60;
const MIN = 60 * 1000;
const lower = (s) => String(s || '').trim().toLowerCase();

/** "1 h 5 min" / "42 min" for a span in ms (rounded up, so 30 s reads as 1 min). */
function minutesLeft(ms) {
  const m = Math.max(1, Math.ceil(ms / MIN));
  if (m < 60) return `${m} min`;
  return m % 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m / 60} h`;
}

/**
 * @param {string} file JSON file holding {profileId: {holder, start, until}}
 * @param {{now?: () => number, admins?: string[], isAdmin?: (email: string) => boolean, onChange?: (list) => void}} [opts]
 *   isAdmin (the lab's member list) wins over the fixed admins list.
 */
function createReservations(file, { now = Date.now, admins = [], isAdmin = null, onChange = () => {} } = {}) {
  const adminSet = new Set(admins.map(lower).filter(Boolean));
  const admin = isAdmin || ((email) => adminSet.has(lower(email)));
  let items = {};
  try { items = JSON.parse(fs.readFileSync(file, 'utf8')) || {}; } catch { items = {}; }

  const active = () => {
    const t = now();
    items = Object.fromEntries(Object.entries(items).filter(([, r]) => r && r.until > t));
    return items;
  };
  const list = () => ({ now: now(), items: { ...active() } });
  const save = () => {
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(items, null, 2), { mode: 0o600 });
    fs.renameSync(tmp, file);
    onChange(list());
  };
  const describe = (r) => `Reserved by ${r.holder} for another ${minutesLeft(r.until - now())}.`;

  return {
    list,
    isAdmin: admin,

    /** Throws (with who and how long) when someone else holds the device. */
    check(email, profileId) {
      const r = active()[profileId];
      if (r && r.holder !== lower(email)) throw new Error(describe(r));
    },

    /** Reserve, or extend your own reservation by `minutes`. */
    reserve(email, profileId, minutes) {
      if (!profileId || typeof profileId !== 'string') throw new Error('Which device? No profile id given.');
      if (!Number.isInteger(minutes) || minutes < 1 || minutes > MAX_MINUTES) {
        throw new Error(`Reserve for whole minutes, 1 to ${MAX_MINUTES}.`);
      }
      const who = lower(email);
      const t = now();
      const r = active()[profileId];
      if (r && r.holder !== who) throw new Error(describe(r));
      const until = Math.min((r ? r.until : t) + minutes * MIN, t + MAX_MINUTES * MIN);
      items = { ...items, [profileId]: { holder: who, start: r ? r.start : t, until } };
      save();
      return items[profileId];
    },

    /** Release: the holder, or an admin. Releasing a free device is a no-op. */
    release(email, profileId) {
      const r = active()[profileId];
      if (!r) return false;
      if (r.holder !== lower(email) && !admin(email)) {
        throw new Error(`Only ${r.holder} (or an admin) can release this reservation.`);
      }
      items = Object.fromEntries(Object.entries(items).filter(([id]) => id !== profileId));
      save();
      return true;
    },

    /** Someone left the lab: free everything they held. */
    releaseHolder(email) {
      const who = lower(email);
      const kept = Object.fromEntries(Object.entries(active()).filter(([, r]) => r.holder !== who));
      if (Object.keys(kept).length === Object.keys(items).length) return 0;
      const n = Object.keys(items).length - Object.keys(kept).length;
      items = kept;
      save();
      return n;
    },
  };
}

module.exports = { createReservations, minutesLeft, MAX_MINUTES };
