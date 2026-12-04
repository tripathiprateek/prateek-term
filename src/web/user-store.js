'use strict';
/**
 * Per-person storage for the web client.
 *
 * Each signed-in email gets its own folder, named by a hash of the email so no
 * email can steer a path: <base>/users/<sha256(email)[0:16]>/ (0700), holding
 * connection-profiles.json, settings.json and session.json (0600).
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

function createUserStore(baseDir) {
  const dirFor = (email) => {
    const hash = crypto.createHash('sha256').update(String(email).trim().toLowerCase()).digest('hex').slice(0, 16);
    const dir = path.join(baseDir, 'users', hash);
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    fs.chmodSync(dir, 0o700);
    return dir;
  };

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
    const list = readJson(path.join(dirFor(email), PROFILES), []);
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

    /** Replace the person's profiles; a blank secret keeps the stored one. */
    saveProfiles(email, incoming) {
      const byId = new Map(stored(email).map((p) => [p.id, p]));
      const merged = (Array.isArray(incoming) ? incoming : []).map((p) => {
        const old = byId.get(p.id);
        if (!old) return { ...p };
        const keep = {};
        for (const f of SECRET_FIELDS) if (!p[f] && old[f]) keep[f] = old[f];
        return { ...p, ...keep };
      });
      writeJson(path.join(dirFor(email), PROFILES), merged);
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
