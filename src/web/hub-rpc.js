'use strict';
/**
 * The hub's browser router (multi-lab Phase 2): every call a browser page makes
 * arrives here, and is answered by the hub or sent to one lab's LabLink
 * (lab-link.js). This is the isolation boundary between labs for pages.
 *
 *  - Hub: renderer:ready, settings:*, session:* (localRpc, the hub's own rpc),
 *    members:* and lab:info / lab:rename for the page's selected lab, labs:*.
 *  - Selected lab: profiles:*, reservations:*, connection:connect,
 *    serial:list-ports, terminal:create, serial:connect.
 *  - A terminal / serial call with an id goes to the lab that owns that id,
 *    whichever lab is selected. Ids are the page's own (id-map.js): an id this
 *    page was not given answers false (adopt: not adopted) and reaches no lab.
 *  - Every call routed to a lab checks membership of that lab first, and
 *    carries as = {email, admin} for the lab to trust; a call that opens a
 *    terminal or serial port also carries localShell (the person's setting).
 *  - Someone in no lab may only use renderer:ready, members:me,
 *    members:request (always the local lab: invite only) and labs:list ([]).
 *  - Lab events reach a page only if they are its own: an addressed event goes
 *    to that page only if it used that lab, with ids swapped for the page's (an
 *    unmapped id is dropped); any other event, addressed or lab-wide, only
 *    while that lab is the page's selected lab and the person is a member there.
 *    Only terminal / serial / profiles / reservations events pass.
 *  - Lab keys appear once, in the labs:create / labs:rotate-key reply's install
 *    command, and never in labs:list, events or logs.
 */

const { createIdMap } = require('./id-map');
const { memberHandlers } = require('./member-handlers');
const { LOCAL } = require('./labs');

const DEFAULT_LABS_HOST = 'labs.prateek.uk';
const NOT_ADOPTED = { success: false, lostOutput: false, authPending: false };
const OPENS = { 'terminal:create': 'terminal', 'serial:connect': 'serial' };
const BY_ID = {
  'terminal:input': 'terminal', 'terminal:resize': 'terminal', 'terminal:kill': 'terminal',
  'terminal:release': 'terminal', 'terminal:auth-done': 'terminal',
  'serial:write': 'serial', 'serial:close': 'serial',
};
const ID_EVENTS = {
  'terminal:data': 'terminal', 'terminal:exit': 'terminal', 'terminal:auth': 'terminal',
  'serial:data': 'serial', 'serial:exit': 'serial',
};
const LAB_EVENTS = new Set([...Object.keys(ID_EVENTS), 'profiles:changed', 'reservations:changed']);
const EXITS = new Set(['terminal:exit', 'serial:exit']);
const TO_SELECTED = new Set(['connection:connect', 'serial:list-ports']);

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const lower = (s) => String(s ?? '').trim().toLowerCase();
const toLocalRpc = (ch) => ch === 'renderer:ready' || ch.startsWith('settings:') || ch.startsWith('session:');
const toSelectedLab = (ch) => TO_SELECTED.has(ch) || ch.startsWith('profiles:') || ch.startsWith('reservations:');
const labIdArg = (args) => String(isObj(args[0]) ? args[0].id : args[0]);

/**
 * @param {{labs: ReturnType<import('./labs').createLabs>, links: Map<string, object>,
 *          localRpc: {handle: Function}, store: object, log?: Function,
 *          broadcast?: (ch: string, payload: any) => void, drop?: (labId: string) => void,
 *          env?: Record<string, string|undefined>}} deps
 */
function createHubRpc({ labs, links, localRpc, store, log = () => {}, broadcast = () => {}, drop = () => {}, env = process.env }) {
  const conns = new Map(); // conn id -> {c, selected, map, used: Set<labId>}
  const subscribed = new WeakSet();

  const noLab = (id) => new Error(`No lab with id "${id}".`);
  const labName = (labId) => labs.get(labId)?.name ?? 'this lab';
  /** A known lab whose agent is not connected (new, after a hub restart, or key just rotated). */
  const offline = (labId) => new Error(`Lab ${JSON.stringify(labName(labId))} is offline.`);
  const notMember = (labId, email) => new Error(`You're not a member of ${labName(labId)}. Ask a lab admin to add ${email}.`);
  /** A lab that is gone has no members. */
  const isMemberOf = (labId, email) => {
    try { return labs.members(labId).isMember(email); } catch { return false; }
  };
  const settingsOf = (email) => store.loadJSON(email, 'settings', {}) || {};
  const inAnyLab = (email) => labs.labsFor(email).length > 0;

  /** Saved choice if still a member, else local if a member, else the first lab by name. */
  function defaultLab(email, except = null) {
    const mine = labs.labsFor(email).filter((l) => l.id !== except);
    const saved = settingsOf(email).selectedLab;
    if (mine.some((l) => l.id === saved)) return saved;
    if (mine.some((l) => l.id === LOCAL)) return LOCAL;
    const first = [...mine].sort((a, b) => a.name.localeCompare(b.name))[0];
    return first ? first.id : LOCAL;
  }

  function stateOf(c) {
    if (!conns.has(c.id)) conns.set(c.id, { c, selected: defaultLab(c.email), map: createIdMap(), used: new Set() });
    return conns.get(c.id);
  }

  // ---- events from labs ----

  /** A page sees a lab's own news only while that lab is selected AND it is a member there. */
  const onLab = (st, labId) => st.selected === labId && isMemberOf(labId, st.c.email);

  function toSelected(labId, ch, payload) {
    for (const st of conns.values()) if (onLab(st, labId)) st.c.owner.send(ch, payload);
  }

  function onLabEvent(labId, connId, ch, payload) {
    if (!LAB_EVENTS.has(ch)) return;
    const kind = ID_EVENTS[ch];
    if (connId === null || connId === undefined) {
      if (!kind) toSelected(labId, ch, payload); // an id with no page cannot be mapped
      return;
    }
    const st = conns.get(connId);
    if (!st || !st.used.has(labId)) return;
    if (!kind) {
      if (onLab(st, labId)) st.c.owner.send(ch, payload); // not lab A's list under lab B
      return;
    }
    if (!isObj(payload)) return;
    const hubId = st.map.toHub(labId, kind, payload.id);
    if (hubId === null) return;
    if (EXITS.has(ch)) st.map.remove(labId, kind, payload.id);
    st.c.owner.send(ch, { ...payload, id: hubId });
  }

  function subscribe(labId, link) {
    if (!link || subscribed.has(link)) return;
    subscribed.add(link);
    link.onEvent((connId, ch, payload) => onLabEvent(labId, connId, ch, payload));
  }
  const subscribeAll = () => { for (const [id, link] of links) subscribe(id, link); };

  /** End every id a page holds on a lab, telling the page, so no dead tab looks alive. */
  function endIds(st, labId) {
    for (const { kind, hubId } of st.map.forgetLab(labId)) {
      st.c.owner.send(`${kind}:exit`, kind === 'terminal' ? { id: hubId, exitCode: -1 } : { id: hubId });
    }
  }

  // ---- calls routed to a lab ----

  async function route(st, labId, ch, args, onOpened) {
    const { id: connId, email } = st.c;
    const m = labs.members(labId); // a lab no longer in the registry throws "No lab ..."
    if (!m.isMember(email)) throw notMember(labId, email);
    const link = links.get(labId);
    if (!link) throw offline(labId); // members() above already threw "No lab" for an unknown id
    subscribe(labId, link);
    st.used.add(labId);
    // localShell matters only when something opens (R1); reading settings per keystroke would not.
    const as = Object.hasOwn(OPENS, ch)
      ? { email, admin: m.isAdmin(email), localShell: settingsOf(email).webLocalShell !== false }
      : { email, admin: m.isAdmin(email) };
    return link.call(connId, email, ch, args, as, onOpened);
  }

  /**
   * The page's id is made in the link's onOpened hook, synchronously with the
   * reply, so the frames that follow it in the same socket read (first output,
   * the SSH password prompt) already map. A link that never calls the hook is
   * mapped after the reply instead.
   */
  async function routeOpen(st, ch, args) {
    const labId = st.selected;
    let opened = false;
    let hubId = null;
    const onOpened = (value) => {
      opened = true;
      if (isObj(value)) hubId = st.map.add(labId, OPENS[ch], value.id);
    };
    const reply = await route(st, labId, ch, args, onOpened);
    if (!isObj(reply)) return reply;
    if (!opened) hubId = st.map.add(labId, OPENS[ch], reply.id);
    if (hubId === null) throw new Error('The lab answered without an id.');
    return { ...reply, id: hubId };
  }

  async function routeById(st, ch, args) {
    const a = isObj(args[0]) ? args[0] : {};
    const hit = st.map.lookup(BY_ID[ch], a.id);
    if (!hit) return false;
    return route(st, hit.labId, ch, [{ ...a, id: hit.labVal }, ...args.slice(1)]);
  }

  /** The page's id is already mapped (it can only adopt an id it holds), so output replayed with the reply maps too. */
  async function adopt(st, args) {
    const hit = st.map.lookup('terminal', args[0]);
    if (!hit) return { ...NOT_ADOPTED };
    return route(st, hit.labId, 'terminal:adopt', [hit.labVal]);
  }

  // ---- hub channels ----

  /** settings:save never changes selectedLab: only labs:select does (a page's copy may be stale). */
  function keepSelection(email, s) {
    const { selectedLab: _fromPage, ...rest } = isObj(s) ? s : {};
    const saved = settingsOf(email).selectedLab;
    return saved === undefined ? rest : { ...rest, selectedLab: saved };
  }

  function localCall(st, ch, args) {
    const { c } = st;
    if (ch !== 'renderer:ready' && !inAnyLab(c.email)) throw notMember(st.selected, c.email);
    if (ch === 'settings:save') return localRpc.handle(c, ch, [keepSelection(c.email, args[0]), ...args.slice(1)]);
    return localRpc.handle(c, ch, args);
  }

  const handlersFor = (labId) => memberHandlers({
    members: labs.members(labId), labName: () => labs.get(labId).name, log, broadcast,
  });

  function needSelectedMember(st) {
    if (!labs.members(st.selected).isMember(st.c.email)) throw notMember(st.selected, st.c.email);
  }

  function memberCall(st, ch, args) {
    const { c } = st;
    if (ch === 'members:request') return handlersFor(LOCAL)['members:request'](c, args);
    if (ch === 'members:me') {
      return { ...handlersFor(st.selected)['members:me'](c, args), labId: st.selected, anyLab: inAnyLab(c.email) };
    }
    needSelectedMember(st);
    const fn = handlersFor(st.selected)[ch];
    return fn ? fn(c, args) : null;
  }

  function labCall(st, ch, args) {
    needSelectedMember(st);
    const { email } = st.c;
    const id = st.selected;
    if (ch === 'lab:info') return { name: labs.get(id).name, admin: labs.members(id).isAdmin(email) };
    const name = labs.rename(email, id, args[0]);
    log(`[web] ${email} renamed lab ${id} to "${name}"`);
    toSelected(id, 'lab:changed', { name });
    broadcast('labs:changed', {});
    return name;
  }

  function labItem(id, email) {
    const g = labs.get(id);
    const link = links.get(id);
    const info = (id !== LOCAL && link && link.info()) || {};
    return {
      id, name: g.name, owner: g.owner, online: id === LOCAL || !!(link && link.online()),
      lastSeen: g.lastSeen, admin: labs.members(id).isAdmin(email),
      agentVersion: id === LOCAL ? null : info.agentVersion ?? null, refused: info.refused ?? null,
    };
  }

  /** Your labs; every lab for a hub admin. Someone in no lab gets []. */
  function listLabs(st) {
    const { email } = st.c;
    const ids = labs.members(LOCAL).isHubAdmin(email) ? labs.ids() : labs.labsFor(email).map((l) => l.id);
    return ids.map((id) => labItem(id, email));
  }

  function selectLab(st, args) {
    const id = labIdArg(args);
    const { email } = st.c;
    // A lab you are not in looks exactly like one that does not exist.
    if (!labs.labsFor(email).some((l) => l.id === id)) throw noLab(id);
    st.selected = id;
    store.saveJSON(email, 'settings', { ...settingsOf(email), selectedLab: id });
    return { id, name: labs.get(id).name };
  }

  /**
   * The one-line install. The key is only in curl's header: the endpoint writes it into the script it serves,
   * so nothing secret passes through sudo, which logs the environment it keeps. A non-default host passes
   * HUB_URL (not a secret) through sudo, so the agent dials this hub.
   */
  const installCommand = (key) => {
    const host = env.LABS_HOST || DEFAULT_LABS_HOST;
    const fetch = `curl -fsSL --proto '=https' -H "Authorization: Bearer ${key}" https://${host}/install.sh`;
    if (host === DEFAULT_LABS_HOST) return `${fetch} | sudo bash`;
    return `${fetch} | HUB_URL=https://${host} sudo --preserve-env=HUB_URL bash`;
  };

  /** After a key rotation or removal: drop the lab's socket, end its ids on every page, move pages off it. */
  function cutOff(labId) {
    try { drop(labId); } catch (e) { log(`[labs] could not drop lab ${labId}: ${e.message}`); }
    for (const st of conns.values()) {
      endIds(st, labId);
      if (st.selected === labId) st.selected = defaultLab(st.c.email, labId);
    }
    broadcast('labs:changed', {});
  }

  const LABS = {
    'labs:list': listLabs,
    'labs:select': selectLab,
    'labs:create': (st, args) => {
      const a = isObj(args[0]) ? args[0] : {};
      const { id, key } = labs.create(st.c.email, { name: a.name, owner: a.owner });
      log(`[labs] ${st.c.email} created lab ${id}`);
      broadcast('labs:changed', {});
      return { id, installCommand: installCommand(key) };
    },
    'labs:rotate-key': (st, args) => {
      const id = labIdArg(args);
      const { key } = labs.rotateKey(st.c.email, id);
      log(`[labs] ${st.c.email} rotated the key of lab ${id}`);
      cutOff(id);
      return { installCommand: installCommand(key) };
    },
    'labs:remove': (st, args) => {
      const id = labIdArg(args);
      labs.remove(st.c.email, id);
      log(`[labs] ${st.c.email} removed lab ${id}`);
      cutOff(id);
      return true;
    },
  };

  // ---- the interface ----

  async function handle(c, channel, args) {
    const ch = String(channel);
    const a = Array.isArray(args) ? args : [];
    const st = stateOf(c);
    if (toLocalRpc(ch)) return localCall(st, ch, a);
    if (ch.startsWith('members:')) return memberCall(st, ch, a);
    if (ch === 'lab:info' || ch === 'lab:rename') return labCall(st, ch, a);
    if (Object.hasOwn(LABS, ch)) return LABS[ch](st, a);
    if (Object.hasOwn(OPENS, ch)) return routeOpen(st, ch, a);
    if (ch === 'terminal:adopt') return adopt(st, a);
    if (Object.hasOwn(BY_ID, ch)) return routeById(st, ch, a);
    if (toSelectedLab(ch)) return route(st, st.selected, ch, a);
    if (!inAnyLab(c.email)) throw notMember(st.selected, c.email);
    return null;
  }

  /** The page went away: close it on every lab it used, and forget it. */
  function close(c) {
    const st = conns.get(c.id);
    if (!st) return;
    conns.delete(c.id);
    for (const labId of st.used) {
      const link = links.get(labId);
      try { if (link) link.close(c.id); } catch (e) { log(`[labs] closing ${c.id} on lab ${labId} failed: ${e.message}`); }
    }
  }

  /**
   * Someone left a lab: their ids there end, pages that had it selected move to
   * their default lab, and every page of theirs is told (labs:changed).
   */
  function dropPerson(labId, email) {
    const who = lower(email);
    for (const st of conns.values()) {
      if (lower(st.c.email) !== who) continue;
      endIds(st, labId);
      if (st.selected === labId) st.selected = defaultLab(st.c.email, labId);
      st.c.owner.send('labs:changed', {});
    }
  }

  /** A lab was added, went online or offline: listen to any new link and tell every page. */
  function labsChanged() {
    subscribeAll();
    broadcast('labs:changed', {});
  }

  subscribeAll();
  return { handle, close, dropPerson, labsChanged };
}

module.exports = { createHubRpc };
