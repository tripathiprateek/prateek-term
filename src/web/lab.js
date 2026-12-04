'use strict';
/**
 * The lab this server is (multi-lab Phase 1): its display name, e.g.
 * "Prateek's Lab", set by an admin (ADMIN_EMAILS) and shown in the web
 * sidebar and to agents. Kept in <base>/shared/lab.json as {name}.
 *
 * ponytail: one lab per server. Phase 2 (lab agents dialling a hub) turns this
 * into a list of labs with ids; names stay the human-facing handle.
 */

const fs = require('fs');
const path = require('path');

const MAX_NAME = 60;
const key = (s) => String(s ?? '').trim().replace(/\s+/g, ' ').toLowerCase();

function cleanName(name) {
  // eslint-disable-next-line no-control-regex
  const n = String(name ?? '').replace(/[\u0000-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim();
  if (!n || n.length > MAX_NAME) throw new Error(`A lab name is 1 to ${MAX_NAME} characters.`);
  return n;
}

/**
 * @param {string} file
 * @param {{defaultName?: string, isAdmin?: (email: string) => boolean}} [opts]
 */
function createLab(file, { defaultName = 'Lab', isAdmin = () => false } = {}) {
  const name = () => {
    try {
      const n = JSON.parse(fs.readFileSync(file, 'utf8')).name;
      return typeof n === 'string' && n ? n : defaultName;
    } catch { return defaultName; }
  };

  return {
    name,
    info: (email) => ({ name: name(), admin: !!isAdmin(email) }),
    matches: (other) => key(other) === key(name()),
    rename(email, newName) {
      if (!isAdmin(email)) throw new Error('Only an admin can rename the lab.');
      const n = cleanName(newName);
      fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
      const tmp = `${file}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify({ name: n }, null, 2), { mode: 0o600 });
      fs.renameSync(tmp, file);
      return n;
    },
  };
}

module.exports = { createLab, cleanName, MAX_NAME };
