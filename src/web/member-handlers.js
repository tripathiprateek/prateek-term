'use strict';
/**
 * The members:* channel handlers, shared by the single-lab dispatcher (rpc.js)
 * and the hub's browser router (hub-rpc.js), so the rules live in one place.
 *
 *  - Who may do what is decided by the member list itself (members.js): only a
 *    lab admin lists, adds, changes or removes members, or declines a request.
 *  - members:me and members:request are what a signed-in non-member may still
 *    do; the caller decides who reaches the other handlers.
 *  - Every change is announced with members:changed {} (no names in it), so
 *    pages re-check what they may see.
 *  - Logs name who did what to whom, never anything else.
 */

/**
 * @param {{members: ReturnType<import('./members').createMembers>,
 *          labName?: () => string|null, log?: (...a: any[]) => void,
 *          broadcast?: (ch: string, payload: any) => void}} deps
 * @returns {Record<string, (c: {email: string}, args: any[]) => any>}
 */
function memberHandlers({ members, labName = () => null, log = () => {}, broadcast = () => {} }) {
  const changed = (result) => { broadcast('members:changed', {}); return result; };
  return {
    'members:me': (c) => ({ ...members.me(c.email), labName: labName() }),
    'members:request': (c) => {
      members.request(c.email);
      log(`[web] ${c.email} asked to join the lab`);
      return changed(true);
    },
    'members:list': (c) => members.list(c.email),
    'members:add': (c, [email, role]) => {
      members.add(c.email, email, role || 'member');
      log(`[web] ${c.email} added ${email} as ${role || 'member'}`);
      return changed(true);
    },
    'members:set-role': (c, [email, role]) => {
      members.setRole(c.email, email, role);
      log(`[web] ${c.email} made ${email} ${role}`);
      return changed(true);
    },
    'members:remove': (c, [email]) => {
      const done = members.remove(c.email, email);
      if (done) log(`[web] ${c.email} removed ${email} from the lab`);
      return changed(done);
    },
    'members:decline': (c, [email]) => {
      const done = members.decline(c.email, email);
      if (done) log(`[web] ${c.email} declined ${email}'s request`);
      return changed(done);
    },
  };
}

module.exports = { memberHandlers };
