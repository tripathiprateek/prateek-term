'use strict';
/**
 * One browser page's terminal and serial ids across labs (hub-rpc.js). Every
 * lab numbers its own PTYs from 1, so the hub gives each page its own ids and
 * keeps hubId <-> (labId, the lab's id) here.
 *
 *  - Ids count from 1 per page, shared by both kinds: a terminal gets the
 *    number n, a serial port the string "serial-n" (the renderer's shapes).
 *  - Only ids handed out here, in exactly the type handed out, can be looked
 *    up (no coercion: true, "1" or " 1 " are not 1); anything else is not found.
 *  - One lab id maps to one page id: a lab reusing an id replaces the old entry.
 */

const KINDS = new Set(['terminal', 'serial']);
const validLabId = (v) => (typeof v === 'number' && Number.isFinite(v)) || (typeof v === 'string' && v !== '');
const hubKey = (kind, hubId) => `${kind}|${hubId}`;
/** Exactly the shapes handed out: a positive safe integer, or "serial-<n>". No coercion. */
const SERIAL_RE = /^serial-[1-9][0-9]*$/;
const validHubId = (kind, v) => (kind === 'terminal'
  ? Number.isSafeInteger(v) && v > 0
  : typeof v === 'string' && SERIAL_RE.test(v));
const labKey = (labId, kind, labVal) => `${labId}|${kind}|${typeof labVal}|${String(labVal)}`;

function createIdMap() {
  let next = 0;
  const byHub = new Map(); // hubKey -> {labId, kind, labVal, hubId}
  const byLab = new Map(); // labKey -> hubId

  function remove(labId, kind, labVal) {
    const k = labKey(labId, kind, labVal);
    const hubId = byLab.get(k);
    if (hubId === undefined) return null;
    byLab.delete(k);
    byHub.delete(hubKey(kind, hubId));
    return hubId;
  }

  return {
    /** A new page id for the lab's id, or null when the lab's id is unusable. */
    add(labId, kind, labVal) {
      if (!KINDS.has(kind) || !validLabId(labVal)) return null;
      remove(labId, kind, labVal);
      next += 1;
      const hubId = kind === 'terminal' ? next : `serial-${next}`;
      byHub.set(hubKey(kind, hubId), { labId, kind, labVal, hubId });
      byLab.set(labKey(labId, kind, labVal), hubId);
      return hubId;
    },
    /** {labId, labVal} for a page id this page was given, else null. */
    lookup(kind, hubId) {
      if (!KINDS.has(kind) || !validHubId(kind, hubId)) return null;
      const e = byHub.get(hubKey(kind, hubId));
      return e ? { labId: e.labId, labVal: e.labVal } : null;
    },
    /** The page id for a lab's id, else null. */
    toHub(labId, kind, labVal) {
      const hubId = byLab.get(labKey(labId, kind, labVal));
      return hubId === undefined ? null : hubId;
    },
    remove,
    /** Forget every id on one lab; returns what was forgotten, as [{kind, hubId}]. */
    forgetLab(labId) {
      const gone = [...byHub.values()].filter((e) => e.labId === labId);
      for (const e of gone) remove(e.labId, e.kind, e.labVal);
      return gone.map((e) => ({ kind: e.kind, hubId: e.hubId }));
    },
  };
}

module.exports = { createIdMap };
