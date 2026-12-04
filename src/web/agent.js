'use strict';
/**
 * The web server's AI-agent tools, served over MCP by mcp-http.js. Same tool
 * names as the desktop app (src/mcp/server.js), but acting for ONE signed-in
 * person: their stored profiles (only those with AI access), their own agent
 * sessions, their "Allow local terminals" setting. Not offered yet: file
 * transfer, serial, adding/removing profiles.
 *
 * Output handling is the desktop bridge's (agent-buffers.js), one instance per
 * person, so a session id from one person is unknown to everyone else.
 */

const os = require('os');
const { createAgentBuffers } = require('../main/agent-buffers');
const { profileSpawnSpec, localSpawnSpec, localShellAllowed } = require('./rpc');
const { minutesLeft } = require('./reservations');

const MAX_SESSIONS = 10;
const AUTH_FAILED_RE = /permission denied|authentication fail|no more authentication|connection refused|connection closed|connection reset|could not resolve hostname|connection timed out/i;
const HOSTNAME_RE = /^[A-Za-z0-9][A-Za-z0-9.-]{0,252}$/;
// Agents read output, not a pager: keep tools from stopping at "--More--".
const AGENT_ENV = { PAGER: 'cat', SYSTEMD_PAGER: 'cat', GIT_PAGER: 'cat', LESS: '' };

const str = (description) => ({ type: 'string', description });
const SESSION = { session_id: str('Session ID from connect or list_sessions.') };
const LAB = { lab: str('Lab name (optional; list_profiles shows it). A wrong name is refused.') };
const TOOLS = [
  { name: 'list_profiles', description: 'List your saved profiles that have AI access turned on (the per-profile AI toggle in Prateek-Term). Tags do not grant access.', inputSchema: { type: 'object', properties: {} } },
  { name: 'list_sessions', description: 'List your open agent sessions on this server.', inputSchema: { type: 'object', properties: {} } },
  {
    name: 'connect',
    description: 'Open a terminal session from the Prateek-Term server: profileName for a saved AI-enabled profile, or protocol "local" for a shell on the server itself (if your settings allow local terminals).',
    inputSchema: { type: 'object', properties: { ...LAB, profileName: str('Name of a saved AI-enabled profile (from list_profiles).'), protocol: { type: 'string', enum: ['local'], description: 'Use "local" for a shell on the server; omit when using profileName.' } } },
  },
  {
    name: 'run_command',
    description: 'Run a shell command in a session at a shell prompt; returns its output and exit code.',
    inputSchema: { type: 'object', properties: { ...SESSION, command: str('Shell command to run.'), timeout_ms: { type: 'number', description: 'Max wait in ms (default 30000, max 120000).' } }, required: ['session_id', 'command'] },
  },
  { name: 'send_input', description: 'Send raw input to a session (answers to prompts, Ctrl+C as \\x03).', inputSchema: { type: 'object', properties: { ...SESSION, data: str('Text to send. \\r is Enter.') }, required: ['session_id', 'data'] } },
  { name: 'read_output', description: 'Read and clear the output buffered since the last read.', inputSchema: { type: 'object', properties: SESSION, required: ['session_id'] } },
  { name: 'get_status', description: 'Session state: idle, running_command, waiting_for_input, busy or disconnected.', inputSchema: { type: 'object', properties: SESSION, required: ['session_id'] } },
  { name: 'disconnect', description: 'Close a session.', inputSchema: { type: 'object', properties: SESSION, required: ['session_id'] } },
  {
    name: 'reserve_device',
    description: 'Reserve a device (an AI-enabled profile) so nobody else can open a new connection to it until you release it or the time runs out. Calling it again on your own reservation extends it (8 hours from now at most). Exclusive: there is no shared mode.',
    inputSchema: { type: 'object', properties: { ...LAB, profileName: str('Name of a saved AI-enabled profile (from list_profiles).'), minutes: { type: 'number', description: 'How long, in whole minutes (default 60, max 480).' } }, required: ['profileName'] },
  },
  { name: 'release_device', description: 'Release your reservation on a device (an admin may release anyone\'s).', inputSchema: { type: 'object', properties: { ...LAB, profileName: str('Name of the reserved profile.') }, required: ['profileName'] } },
  { name: 'roll_call', description: 'Self-check: who this endpoint acts for, how many profiles have AI access, whether local terminals are allowed, and your open sessions. Run it first when setting up.', inputSchema: { type: 'object', properties: {} } },
];

function createAgent({ sessions, store, buildCommand, platform, env = process.env, log = () => {}, connectTimeoutMs = 15000, localHostname = os.hostname(), reservations = null, lab = null, members = null, localShell = (email) => localShellAllowed(store, email), idPrefix = '' }) {
  const people = new Map(); // email -> { buffers, owner, open: Map<id, {name, host, ssh}> }

  /** A saved profile with AI access, by name, or an error the agent can act on. */
  function aiProfile(email, name) {
    const profile = store.loadProfiles(email).find((p) => p.name === name);
    if (!profile) throw new Error(`No profile named ${JSON.stringify(name)}. Use list_profiles.`);
    if (!profile.aiEnabled) throw new Error(`Profile '${profile.name}' does not have AI access turned on.`);
    return profile;
  }
  /** A `lab` argument must name this server's lab (Phase 1: one lab per server). */
  function checkLab(args) {
    if (!lab || args.lab == null || args.lab === '' || lab.matches(args.lab)) return;
    throw new Error(`No lab named ${JSON.stringify(String(args.lab))}. Labs: ${lab.name()}`);
  }
  const labLine = () => (lab ? `Lab: ${lab.name()}\n` : '');
  const needReservations = () => {
    if (!reservations) throw new Error('Reservations are not available on this server.');
    return reservations;
  };
  /** " — reserved by x, 42 min left" for list_profiles, or ''. */
  function heldBy(email, id) {
    if (!reservations) return '';
    const { now, items } = reservations.list();
    const r = items[id];
    if (!r) return '';
    return ` — reserved by ${r.holder === String(email).toLowerCase() ? 'you' : r.holder}, ${minutesLeft(r.until - now)} left`;
  }

  function personFor(email) {
    if (!people.has(email)) {
      const buffers = createAgentBuffers();
      const owner = {
        id: `agent:${email}`,
        isDestroyed: () => false,
        send: (ch, p) => {
          if (ch === 'terminal:data') buffers.appendOutput(p.id, p.data);
          else if (ch === 'terminal:exit') buffers.noteExit(p.id, p.exitCode);
        },
      };
      people.set(email, { buffers, owner, open: new Map() });
    }
    return people.get(email);
  }

  /** This person's session, or an error that reveals nothing about anyone else's. */
  function sessionOf(person, sessionId) {
    const raw = String(sessionId ?? '');
    const id = idPrefix && raw.startsWith(idPrefix) ? raw.slice(idPrefix.length) : raw;
    if (!person.open.has(id)) throw new Error(`Session ${JSON.stringify(sessionId)} not found. Use list_sessions.`);
    return id;
  }
  const pub = (id) => idPrefix + id; // the id as printed to the agent
  const alive = (id) => sessions.terminals.has(Number(id));

  function close(person, id) {
    if (alive(id)) sessions.kill(Number(id));
    person.open.delete(id);
    person.buffers.outputBuffers.delete(id);
  }

  async function connect(email, person, args) {
    if (person.open.size >= MAX_SESSIONS) throw new Error(`You already have ${MAX_SESSIONS} sessions open; disconnect one first.`);
    const sizes = { cols: 200, rows: 50, extraEnv: AGENT_ENV, platform, env, log };
    let spec; let label;
    if (args.profileName) {
      const profile = aiProfile(email, args.profileName);
      if (reservations) reservations.check(email, profile.id);
      if (profile.protocol === 'serial') throw new Error('Serial profiles cannot be opened from the server yet.');
      spec = profileSpawnSpec(store.getProfile(email, profile.id), { buildCommand, ...sizes });
      label = { name: profile.name, host: profile.host || null, ssh: (profile.protocol || 'ssh') === 'ssh' };
    } else if (args.protocol === 'local') {
      if (!localShell(email)) throw new Error('Local terminals are turned off in your Prateek-Term settings.');
      spec = localSpawnSpec(sizes);
      label = { name: 'local', host: null, ssh: false };
    } else {
      throw new Error('Give profileName (a saved AI-enabled profile) or protocol "local". Inline hosts are not accepted: use a saved profile.');
    }

    const id = String(sessions.create(person.owner, spec));
    person.buffers.ensureBuf(id);
    person.open.set(id, label);
    log(`[mcp] ${email} opened agent session ${id} (${label.name})`);
    await person.buffers.waitForPrompt(id, connectTimeoutMs);
    sessions.endAuth(Number(id)); // at a prompt (or timed out): stop typing saved passwords

    const seen = person.buffers.outputBuffers.get(id).buf;
    if (label.ssh && AUTH_FAILED_RE.test(seen)) {
      close(person, id);
      throw new Error(`SSH authentication failed for ${label.host}: ${seen.trim().split(/\r?\n/).pop().slice(0, 200)}`);
    }
    if (!label.ssh) return `Session opened. ID: ${pub(id)}\nUse run_command with session_id="${pub(id)}".`;

    // Prove we reached the device, not a shell on this server.
    const { marker, wrapped } = person.buffers.wrapCommand('hostname');
    sessions.input(Number(id), wrapped);
    const probe = await person.buffers.waitForDone(id, marker, 5000).catch(() => null);
    const remote = probe && probe.output.trim().split(/\r?\n/).pop().trim();
    if (!remote || !HOSTNAME_RE.test(remote)) {
      return `Session opened. ID: ${pub(id)}\nTarget: ${label.host}\nWarning: could not verify the remote hostname (still at a prompt?). Check with read_output.`;
    }
    if (remote === localHostname || remote.split('.')[0] === localHostname.split('.')[0]) {
      close(person, id);
      throw new Error(`The session landed on this server (${remote}) instead of ${label.host}; check the profile.`);
    }
    return `Session opened. ID: ${pub(id)}\nConnected to: ${remote} (${label.host})\nUse run_command with session_id="${pub(id)}".`;
  }

  async function runCommand(person, args) {
    const id = sessionOf(person, args.session_id);
    if (!alive(id)) throw new Error(`Session ${pub(id)} has ended. Use read_output for what it printed, then connect again.`);
    const timeoutMs = Math.max(1000, Math.min(Number(args.timeout_ms) || 30000, 120000));
    const { marker, wrapped } = person.buffers.wrapCommand(String(args.command ?? ''));
    sessions.input(Number(id), wrapped);
    const r = await person.buffers.waitForDone(id, marker, timeoutMs);
    if (r.status === 'waiting_for_input') {
      return `Status: waiting_for_input\nPrompt: ${r.prompt}\n\nThe command is waiting for input; answer with send_input.\n\nOutput so far:\n${r.output || '(no output)'}`;
    }
    return `Exit code: ${r.exitCode}\n\nOutput:\n${r.output || '(no output)'}`;
  }

  function rollCall(email, person) {
    const ai = store.loadProfiles(email).filter((p) => p.aiEnabled);
    return [
      `Acting for: ${email}`,
      ...(lab ? [`Lab: ${lab.name()}`] : []),
      ...(members ? [members.isMember(email)
        ? `Member: yes (${members.isAdmin(email) ? 'admin' : 'member'})`
        : 'Member: no — ask a lab admin to add you; every other tool is refused until then'] : []),
      `Profiles: ${ai.length} profile(s) with AI access${ai.length ? ` (${ai.map((p) => p.name).join(', ')})` : ' — turn on the AI toggle on a profile in Prateek-Term'}`,
      `Local terminals: ${localShell(email) ? 'allowed' : 'turned off in your settings'}`,
      `Open sessions: ${person.open.size} of ${MAX_SESSIONS}`,
    ].join('\n');
  }

  /** Run one tool for one person. Resolves to the text result; throws a message for the agent. */
  async function call(email, name, args = {}) {
    if (members && name !== 'roll_call' && !members.isMember(email)) {
      throw new Error(`You're not a member of ${lab ? lab.name() : 'this lab'}. Ask a lab admin to add ${email}.`);
    }
    const person = personFor(email);
    // Internal calls for a hub (not in TOOLS): data, not text.
    if (name === '__profile_names') return store.loadProfiles(email).filter((p) => p.aiEnabled).map((p) => p.name);
    if (name === '__session_count') return person.open.size;
    checkLab(args);
    switch (name) {
      case 'list_profiles': {
        const ai = store.loadProfiles(email).filter((p) => p.aiEnabled);
        if (!ai.length) return labLine() + 'No profiles with AI access. Turn on the AI toggle on a profile in Prateek-Term (tags do not grant access).';
        return `${labLine()}Profiles with AI access:\n${ai.map((p) => `• ${p.name} [${p.protocol || 'ssh'}]${p.host ? ` → ${p.username ? `${p.username}@` : ''}${p.host}${p.port && p.port !== 22 ? `:${p.port}` : ''}` : ''}${heldBy(email, p.id)}`).join('\n')}`;
      }
      case 'reserve_device': {
        const profile = aiProfile(email, args.profileName);
        const minutes = args.minutes == null ? 60 : Number(args.minutes);
        const r = needReservations().reserve(email, profile.id, minutes);
        log(`[mcp] ${email} reserved '${profile.name}' (+${minutes} min)`);
        return `Reserved '${profile.name}' for you until ${new Date(r.until).toISOString()} (${minutesLeft(r.until - Date.now())} left).`;
      }
      case 'release_device': {
        const profile = aiProfile(email, args.profileName);
        const done = needReservations().release(email, profile.id);
        if (done) log(`[mcp] ${email} released '${profile.name}'`);
        return done ? `Released '${profile.name}'.` : `'${profile.name}' was not reserved.`;
      }
      case 'list_sessions': {
        if (!person.open.size) return 'No active sessions.';
        return JSON.stringify([...person.open].map(([id, s]) => ({ id: pub(id), profile: s.name, host: s.host, state: person.buffers.sessionState(id, alive(id)).state })), null, 2);
      }
      case 'connect': return connect(email, person, args);
      case 'run_command': return runCommand(person, args);
      case 'send_input': {
        const id = sessionOf(person, args.session_id);
        sessions.input(Number(id), String(args.data ?? ''));
        return 'Input sent.';
      }
      case 'read_output': return person.buffers.takeOutput(sessionOf(person, args.session_id)) || '(no buffered output)';
      case 'get_status': {
        const id = sessionOf(person, args.session_id);
        const s = person.buffers.sessionState(id, alive(id));
        return `Session ${pub(id)}: ${s.state}${s.prompt ? `\nPrompt: ${s.prompt}` : ''}${s.pendingCommands ? `\nPending commands: ${s.pendingCommands}` : ''}`;
      }
      case 'disconnect': {
        const id = sessionOf(person, args.session_id);
        close(person, id);
        return `Session ${pub(id)} closed.`;
      }
      case 'roll_call': return rollCall(email, person);
      default: throw new Error(`Unknown tool: ${name}`);
    }
  }

  /** Someone left the lab: close their agent sessions. */
  function dropPerson(email) {
    const person = people.get(email) || people.get(String(email).toLowerCase());
    if (person) for (const id of [...person.open.keys()]) close(person, id);
  }

  function closeAll() {
    for (const person of people.values()) for (const id of [...person.open.keys()]) close(person, id);
  }

  return { tools: TOOLS, call, closeAll, dropPerson };
}

module.exports = { createAgent, TOOLS, MAX_SESSIONS };
