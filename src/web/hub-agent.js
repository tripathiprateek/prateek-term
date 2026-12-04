'use strict';
/**
 * The hub's MCP router (multi-lab Phase 2). It offers what mcp-http.js uses of
 * agent.js's createAgent ({tools, call}), but each tool call goes to the right
 * lab's LabLink.agentCall: the hub's own "local" lab or a remote lab agent.
 * Dropping a person is per lab and done by hub.js on each link; remote labs
 * own their sessions, so there is nothing for the router to close.
 *
 *  - Only tools in TOOLS are routed; anything else (the internal __* names
 *    included) is refused with agent.js's "Unknown tool" error.
 *  - Your labs are labs.labsFor(email). With none, only roll_call works.
 *  - `lab` (name or id, any case) picks a lab; it is not forwarded. Without
 *    it, connect / reserve_device / release_device find the lab by asking each
 *    online lab for its profile names: one match routes, several are ambiguous.
 *  - A session id is "<labId>:<n>": the prefix picks the link and the id is
 *    passed on unchanged. A bare id means "local". An unknown prefix or a lab
 *    you are not in is "not found", so other labs are never revealed.
 *  - Every agent call carries a full `as` {email, admin, localShell}.
 *  - Offline labs are skipped when listing or searching; a call aimed at one
 *    fails with the link's own error.
 *  - Fan-out (profile lookup, session count, list_profiles, list_sessions)
 *    asks labs in parallel with a FANOUT_MS cap each: a lab that does not
 *    answer in time is skipped like an offline one and named where it matters,
 *    so one wedged lab cannot stall MCP for the others. Each lab's session
 *    count is clamped to [0, MAX_SESSIONS]: a lab is an untrusted peer.
 * Nothing here logs arguments, so no password or key can reach a log.
 */

const { TOOLS, MAX_SESSIONS } = require('./agent');
const { LOCAL } = require('./labs');

const SESSION_TOOLS = new Set(['run_command', 'send_input', 'read_output', 'get_status', 'disconnect']);
const PROFILE_TOOLS = new Set(['connect', 'reserve_device', 'release_device']);
const TOOL_NAMES = new Set(TOOLS.map((t) => t.name));
const FANOUT_MS = 5000;
const same = (a, b) => String(a).trim().toLowerCase() === String(b).trim().toLowerCase();

function createHubAgent({ labs, links, store, log = () => {} }) {
  const asFor = (email, labId) => ({
    email,
    admin: labs.members(labId).isAdmin(email),
    localShell: ((store.loadJSON(email, 'settings', {}) || {}).webLocalShell) !== false,
  });
  const isOnline = (id) => !!links.get(id) && links.get(id).online();
  const ask = (email, labId, tool, args = {}, timeoutMs) => {
    const link = links.get(labId);
    if (!link) throw new Error(`Lab ${JSON.stringify(labs.get(labId)?.name ?? labId)} is offline.`);
    return link.agentCall(asFor(email, labId), tool, args, timeoutMs);
  };
  /**
   * Ask every online lab of the person, in parallel, FANOUT_MS each.
   * @returns {Promise<Array<{lab, ok: boolean, value: any}>>} one per online lab; ok false = failed or not answering
   */
  async function askOnline(email, mine, tool) {
    const online = mine.filter((l) => isOnline(l.id));
    const settled = await Promise.allSettled(online.map((l) => ask(email, l.id, tool, {}, FANOUT_MS)));
    return online.map((lab, i) => ({ lab, ok: settled[i].status === 'fulfilled', value: settled[i].status === 'fulfilled' ? settled[i].value : null }));
  }
  const names = (labList) => labList.map((l) => l.name).join(', ');

  function pickLab(mine, wanted) {
    const hit = mine.find((l) => same(l.id, wanted) || same(l.name, wanted));
    if (!hit) throw new Error(`No lab named ${JSON.stringify(String(wanted))}. Your labs: ${names(mine)}`);
    return hit;
  }

  async function labForProfile(email, mine, name) {
    const answers = await askOnline(email, mine, '__profile_names');
    const found = answers.filter((r) => Array.isArray(r.value) && r.value.includes(name)).map((r) => r.lab);
    if (found.length === 1) return found[0];
    if (found.length > 1) throw new Error(`Profile ${JSON.stringify(name)} is in more than one lab: ${names(found)}. Give lab.`);
    const silent = new Set(answers.filter((r) => !r.ok).map((r) => r.lab.id));
    const away = mine.filter((l) => !isOnline(l.id) || silent.has(l.id))
      .map((l) => (silent.has(l.id) ? `${l.name} (not answering)` : l.name));
    if (away.length) throw new Error(`Profile ${JSON.stringify(name)} was not found in your online labs. Offline: ${away.join(', ')}.`);
    throw new Error(`No profile named ${JSON.stringify(name)} in your labs. Use list_profiles.`);
  }

  /** One lab's open-session count as a whole number in [0, MAX_SESSIONS]; anything else is 0. */
  const clampCount = (v) => Math.min(MAX_SESSIONS, Math.max(0, Math.floor(Number(v)) || 0));

  async function sessionTotal(email, mine) {
    const counts = await askOnline(email, mine, '__session_count');
    return counts.reduce((n, r) => n + clampCount(r.value), 0);
  }

  async function labForOpen(email, mine, tool, args) {
    if (args.lab != null && args.lab !== '') return pickLab(mine, args.lab);
    if (args.profileName) return labForProfile(email, mine, args.profileName);
    if (tool === 'connect' && args.protocol === 'local') {
      const local = mine.find((l) => l.id === LOCAL);
      if (local) return local;
      throw new Error('Local terminals are on the hub\'s own lab, which you are not in. Give profileName.');
    }
    throw new Error('Give profileName (a saved AI-enabled profile) or protocol "local". Inline hosts are not accepted: use a saved profile.');
  }

  function labForSession(mine, sessionId) {
    const raw = String(sessionId ?? '');
    const i = raw.indexOf(':');
    const prefix = i < 0 ? LOCAL : raw.slice(0, i);
    const hit = mine.find((l) => l.id === prefix);
    if (!hit) throw new Error(`Session ${JSON.stringify(sessionId)} not found. Use list_sessions.`);
    return hit;
  }

  const stripLab = ({ lab, ...rest }) => rest;

  /** One lab's block of the list_profiles answer. */
  async function profileBlock(email, lab) {
    if (!isOnline(lab.id)) return `Lab: ${lab.name} (offline since ${labs.get(lab.id)?.lastSeen || 'never'})`;
    try {
      const body = String(await ask(email, lab.id, 'list_profiles', {}, FANOUT_MS)).split('\n').filter((l) => !l.startsWith('Lab: ')).join('\n');
      return `Lab: ${lab.name} (online)\n${body}`;
    } catch (e) {
      if (e && e.timedOut) return `Lab: ${lab.name} (not answering)`;
      return `Lab: ${lab.name} (online)\nError: ${e.message}`;
    }
  }

  async function listProfiles(email, mine) {
    return (await Promise.all(mine.map((lab) => profileBlock(email, lab)))).join('\n\n');
  }

  async function listSessions(email, mine) {
    const all = [];
    for (const r of await askOnline(email, mine, 'list_sessions')) {
      try { all.push(...JSON.parse(r.value)); } catch { /* "No active sessions." or a failed lab */ }
    }
    return all.length ? JSON.stringify(all, null, 2) : 'No active sessions.';
  }

  async function rollCall(email, mine) {
    const lines = [`Acting for: ${email}`];
    if (!mine.length) lines.push(`You're not a member of any lab. Ask a lab admin to add ${email}.`);
    const answers = new Map((await askOnline(email, mine, '__profile_names')).map((r) => [r.lab.id, r]));
    for (const l of mine) {
      const r = answers.get(l.id);
      const state = !isOnline(l.id) ? 'offline' : (r && r.ok ? 'online' : 'not answering');
      const count = r && Array.isArray(r.value) ? r.value.length : '?';
      lines.push(`Lab: ${l.name} — ${state} — ${l.admin ? 'admin' : 'member'} — ${count} profiles`);
    }
    lines.push(`Open sessions: ${await sessionTotal(email, mine)} of ${MAX_SESSIONS}`);
    return lines.join('\n');
  }

  /** Run one tool for one person; resolves to text, throws a message for the agent. */
  async function call(email, name, args = {}) {
    if (!TOOL_NAMES.has(name)) throw new Error(`Unknown tool: ${name}`);
    const mine = labs.labsFor(email);
    if (name === 'roll_call') return rollCall(email, mine);
    if (!mine.length) throw new Error(`You're not a member of any lab. Ask a lab admin to add ${email}.`);
    if (name === 'list_profiles') return listProfiles(email, mine);
    if (name === 'list_sessions') return listSessions(email, mine);
    if (SESSION_TOOLS.has(name)) return ask(email, labForSession(mine, args.session_id).id, name, stripLab(args));
    if (!PROFILE_TOOLS.has(name)) throw new Error(`Unknown tool: ${name}`);
    const lab = await labForOpen(email, mine, name, args);
    if (name === 'connect' && await sessionTotal(email, mine) >= MAX_SESSIONS) {
      throw new Error(`You already have ${MAX_SESSIONS} sessions open; disconnect one first.`);
    }
    log(`[mcp] ${email} -> ${name} in lab ${lab.id}`);
    return ask(email, lab.id, name, stripLab(args));
  }

  return { tools: TOOLS, call };
}

module.exports = { createHubAgent, FANOUT_MS };
