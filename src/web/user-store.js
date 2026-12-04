'use strict';
/**
 * Storage for the web client.
 *
 * Each signed-in email gets its own folder, named by a hash of the email so no
 * email can steer a path: <base>/users/<sha256(email)[0:16]>/ (0700), holding
 * settings.json and session.json (0600), and connection-profiles.json unless
 * the profiles are shared (one lab list for everyone, <base>/shared/).
 *
 * Saved passwords and keys are write-only from the browser: loadProfiles strips
 * them, saveProfiles keeps the stored value when the browser sends a blank, and
 * only getProfile (server-side, to connect) returns them.
 */

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const SECRET_FIELDS = ['password', 'proxyPassword', 'pemText'];
const DOCS = new Set(['settings', 'session']);
const PROFILES = 'connection-profiles.json';

/**
 * @param {string} baseDir
 * @param {{sharedProfiles?: boolean}} [opts] sharedProfiles: one profile list for
 *   everyone (a shared lab), at <base>/shared/connection-profiles.json; settings
 *   and session stay per person.
 */
function createUserStore(baseDir, { sharedProfiles = false } = {}) {
  const ensureDir = (dir) => {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    fs.chmodSync(dir, 0o700);
    return dir;
  };
  const dirFor = (email) => {
    const hash = crypto.createHash('sha256').update(String(email).trim().toLowerCase()).digest('hex').slice(0, 16);
    return ensureDir(path.join(baseDir, 'users', hash));
  };
  const profilesFile = (email) => path.join(sharedProfiles ? ensureDir(path.join(baseDir, 'shared')) : dirFor(email), PROFILES);

  const readJson = (file, fallback) => {
    try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
  };

  // Write to a temp file and rename, so a crash never leaves half a file.
  const writeJson = (file, value) => {
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(value, null, 2), { mode: 0o600 });
    fs.renameSync(tmp, file);
  };

  const stored = (email) => {
    const list = readJson(profilesFile(email), []);
    return Array.isArray(list) ? list : [];
  };

  const strip = (p) => {
    const copy = { ...p };
    for (const f of SECRET_FIELDS) delete copy[f];
    return copy;
  };

  return {
    /** Profiles as the browser may see them: no secrets. */
    loadProfiles: (email) => stored(email).map(strip),

    /** The full stored profile, secrets included — server-side only. */
    getProfile: (email, id) => stored(email).find((p) => p.id === id) || null,

    /**
     * Replace the profiles; a blank secret keeps the stored one. With knownIds
     * (the ids this browser last loaded), a profile it never saw — added by
     * someone else since — is kept instead of being deleted by a stale list.
     */
    saveProfiles(email, incoming, { knownIds } = {}) {
      const current = stored(email);
      const byId = new Map(current.map((p) => [p.id, p]));
      const list = Array.isArray(incoming) ? incoming : [];
      const merged = list.map((p) => {
        const old = byId.get(p.id);
        if (!old) return { ...p };
        const keep = {};
        for (const f of SECRET_FIELDS) if (!p[f] && old[f]) keep[f] = old[f];
        return { ...p, ...keep };
      });
      if (knownIds) {
        const known = new Set(knownIds);
        const sent = new Set(list.map((p) => p.id));
        merged.push(...current.filter((p) => !known.has(p.id) && !sent.has(p.id)));
      }
      writeJson(profilesFile(email), merged);
      return merged.map((p) => p.id);
    },

    loadJSON(email, name, fallback) {
      if (!DOCS.has(name)) throw new Error(`unknown document ${name}`);
      return readJson(path.join(dirFor(email), `${name}.json`), fallback);
    },

    saveJSON(email, name, value) {
      if (!DOCS.has(name)) throw new Error(`unknown document ${name}`);
      writeJson(path.join(dirFor(email), `${name}.json`), value);
    },
  };
}

module.exports = { createUserStore, SECRET_FIELDS };
