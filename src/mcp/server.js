#!/usr/bin/env node
/**
 * Prateek-Term — MCP Server
 *
 * Stdio MCP server launched by AI clients (Claude Desktop, Claude Code, etc.)
 * Communicates with the running Prateek-Term Electron app via the HTTP bridge
 * on localhost:29419.
 *
 * Setup: After enabling MCP in Prateek-Term Settings, copy the config snippet
 * shown there into your AI client config.
 *
 * Claude Desktop:  ~/.claude/claude_desktop_config.json
 * Claude Code:     .mcp.json (project) or ~/.claude/mcp.json (global)
 */

// Use direct CJS paths — the SDK exports map doesn't reliably resolve with
// require() across all Node versions (esp. when running outside the asar).
const sdkBase = require.resolve('@modelcontextprotocol/sdk/server').replace(/server[/\\]index\.js$/, '');
const { Server }                = require(sdkBase + 'server/index.js');
const { StdioServerTransport }  = require(sdkBase + 'server/stdio.js');
const { ListToolsRequestSchema, CallToolRequestSchema } = require(sdkBase + 'types.js');
const http  = require('http');
const path  = require('path');
const fs    = require('fs');
const os    = require('os');
const net   = require('net');
const crypto = require('crypto');

const PORT             = parseInt(process.env.PRATEEK_TERM_PORT || '29419', 10);

// Cross-platform token path — mirrors Electron's app.getPath('userData')
function getTokenPath() {
  switch (process.platform) {
    case 'darwin':
      return path.join(os.homedir(), 'Library', 'Application Support', 'prateek-term', 'mcp-token');
    case 'win32':
      return path.join(process.env.APPDATA || os.homedir(), 'prateek-term', 'mcp-token');
    default: // linux + others
      return path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'prateek-term', 'mcp-token');
  }
}
const TOKEN_PATH        = getTokenPath();
const TOKEN_PATH_LEGACY = path.join(os.homedir(), '.prateek-term.mcp-token');

// ── Self-staleness ───────────────────────────────────────────────────────────
// This process is spawned by the MCP client (Claude Desktop, Claude Code, …), never
// by Prateek-Term, so quitting and relaunching the app does NOT refresh it — it goes
// on serving whatever code it loaded at spawn. `mcp:register` rewrites this file on
// upgrade (main.js:1191), so a fix can be installed and still invisible for days:
// the "deployed copy goes stale" trap in docs/mcp.md §5.3. One bug report was chased
// for a full round-trip against a server that had already been fixed on disk.
//
// ponytail: one stat per tool call, and a read + hash only once the mtime has moved. No
// watcher, no timer, no version handshake.
function selfMtimeMs() {
  try { return fs.statSync(__filename).mtimeMs; } catch { return null; }
}
const SELF_MTIME_MS = selfMtimeMs();

// This server's version: a content hash of its own file, read once at load so it names
// the code actually running, not whatever is on disk by the time someone asks.
// Prateek-Term computes the same hash over the bundled copy (src/main/mcp-deploy.js) and
// refreshes the deployed file when they differ. Deployed alone, so it cannot require that
// module — tests/unit/mcp-server-version.test.js pins the two formulas together.
function selfVersion() {
  try { return crypto.createHash('sha256').update(fs.readFileSync(__filename)).digest('hex').slice(0, 12); }
  catch { return 'unknown'; }
}
const SERVER_VERSION = selfVersion();

/**
 * True once this file's CONTENTS have changed underneath the running process.
 *
 * An mtime that moved is only the cue to look. The Register button re-copies server.js
 * unconditionally, which moves the mtime and not one byte; treating that as an update would
 * make every running server drop a call and exit for nothing — and, for a client that does
 * not restart stdio servers, lose the connection. So the bytes are compared, via the same
 * hash that names this server's version. An unreadable file counts as unchanged.
 */
function selfIsStale() {
  const now = selfMtimeMs();
  if (SELF_MTIME_MS === null || now === null || now === SELF_MTIME_MS) return false;
  const v = selfVersion();
  return v !== 'unknown' && v !== SERVER_VERSION;
}

// ── Bridge HTTP client ───────────────────────────────────────────────────────

function readToken() {
  // Try new platform-specific path first, fall back to legacy home-dir token
  const p = fs.existsSync(TOKEN_PATH) ? TOKEN_PATH
          : fs.existsSync(TOKEN_PATH_LEGACY) ? TOKEN_PATH_LEGACY
          : null;
  if (!p) {
    throw new Error(
      'Prateek-Term auth token not found.\n' +
      `Tried:\n  ${TOKEN_PATH}\n  ${TOKEN_PATH_LEGACY}\n` +
      'Make sure Prateek-Term is running and MCP is enabled in Settings → AI / MCP.'
    );
  }
  return fs.readFileSync(p, 'utf8').trim();
}

function bridgeRequest(method, urlPath, body) {
  return new Promise((resolve, reject) => {
    let token;
    try { token = readToken(); } catch (e) { return reject(e); }

    const payload = body ? JSON.stringify(body) : null;
    const opts = {
      hostname: '127.0.0.1',
      port: PORT,
      path: urlPath,
      method,
      headers: {
        'Authorization': `Bearer ${token}`,
        'Content-Type': 'application/json',
        ...(payload ? { 'Content-Length': Buffer.byteLength(payload) } : {}),
      },
    };

    const req = http.request(opts, (res) => {
      let data = '';
      res.on('data', (c) => { data += c; });
      res.on('end', () => {
        try {
          const parsed = JSON.parse(data);
          if (res.statusCode >= 400) {
            // /upload and /download put the reason in `output`, not `error`.
            // Falling straight through to the status line reduced a readable
            // scp failure to a bare "HTTP 500" with the cause thrown away.
            const detail = parsed.error
              || (parsed.output ? String(parsed.output).trim().slice(-2000) : '');
            reject(new Error(detail || `HTTP ${res.statusCode}`));
          } else {
            resolve(parsed);
          }
        } catch {
          reject(new Error(`Invalid JSON from bridge: ${data}`));
        }
      });
    });

    req.on('error', (e) => {
      if (e.code === 'ECONNREFUSED') {
        reject(new Error(
          `Cannot connect to Prateek-Term on port ${PORT}. ` +
          'Make sure Prateek-Term is running and MCP is enabled in Settings.'
        ));
      } else {
        reject(e);
      }
    });

    if (payload) req.write(payload);
    req.end();
  });
}

// ── Tool helpers ─────────────────────────────────────────────────────────────

function textResult(text) {
  return { content: [{ type: 'text', text }] };
}

function jsonResult(obj) {
  return textResult(JSON.stringify(obj, null, 2));
}

// ── roll_call: the self-check ────────────────────────────────────────────────
// Every link the other tools depend on is called by name and must answer. Each
// no-show carries its fix. A link that depends on an absent one is SKIPPED, so
// one real problem is never reported as a cascade of misleading ones.

const PROBE_MS = 3000;
const DEFAULT_PORTS = { ssh: 22, sftp: 22, scp: 22, telnet: 23, ftp: 21 };

/** GET /health needs no token, so it tells "app down" apart from "token wrong". */
function probeBridge() {
  return new Promise((resolve) => {
    const req = http.get({ hostname: '127.0.0.1', port: PORT, path: '/health', timeout: PROBE_MS }, (res) => {
      let data = '';
      res.on('data', (c) => { data += c; });
      res.on('end', () => {
        try { resolve({ ok: res.statusCode === 200, version: JSON.parse(data).version || '?' }); }
        catch { resolve({ ok: false, why: 'something else answered on that port' }); }
      });
    });
    req.on('timeout', () => { req.destroy(); resolve({ ok: false, why: 'timed out' }); });
    req.on('error', (e) => resolve({ ok: false, why: e.code || e.message }));
  });
}

/** Can this computer open a TCP connection to host:port? */
function probeTcp(host, port) {
  return new Promise((resolve) => {
    const sock = net.connect({ host, port });
    const done = (ok, why) => { sock.destroy(); resolve({ ok, why }); };
    sock.setTimeout(PROBE_MS, () => done(false, 'timed out'));
    sock.once('connect', () => done(true));
    sock.once('error', (e) => done(false, e.code || e.message));
  });
}

async function probeDevice(what, profileName, profiles, roll) {
  if (!profiles) return roll.skipped(what, 'needs the profile list');
  const p = profiles.find((x) => x.name === profileName);
  const names = profiles.map((x) => x.name).join(', ') || 'none';
  if (!p) {
    return roll.absent(what, `no AI-enabled profile by that name (available: ${names})`,
      'check the spelling, or turn on that profile\'s AI chip in Prateek-Term');
  }
  if (p.cloudflareAccess) return roll.skipped(what, 'reached through Cloudflare Access, so not probed directly; try connect');
  if (p.proxyEnabled) return roll.skipped(what, 'reached through a jump host, so not probed directly; try connect');
  if (!p.host) return roll.skipped(what, 'not a network device');
  const port = Number(p.port) || DEFAULT_PORTS[String(p.protocol || 'ssh').toLowerCase()] || 22;
  const r = await probeTcp(p.host, port);
  if (r.ok) return roll.present(what, `${p.host}:${port} accepts connections from this computer`);
  return roll.absent(what, `${p.host}:${port} did not answer (${r.why})`,
    'the device is off, on another network, or a firewall is in the way. If it sits behind a jump host, enable that in the profile.');
}

async function rollCall(profileName) {
  const rows = [];
  let missing = 0;
  const roll = {
    present: (what, detail) => rows.push(`PRESENT  ${what} — ${detail}`),
    absent: (what, detail, fix) => { missing += 1; rows.push(`ABSENT   ${what} — ${detail}\n         fix: ${fix}`); },
    skipped: (what, why) => rows.push(`SKIPPED  ${what} — ${why}`),
  };

  roll.present('MCP server', `version ${SERVER_VERSION}, running ${__filename}`);

  const tokenPath = fs.existsSync(TOKEN_PATH) ? TOKEN_PATH : fs.existsSync(TOKEN_PATH_LEGACY) ? TOKEN_PATH_LEGACY : null;
  if (tokenPath) roll.present('Token file', tokenPath);
  else roll.absent('Token file', `not found at ${TOKEN_PATH}`,
    'open Prateek-Term → Settings → AI / MCP and turn MCP on; the app writes this file when its bridge starts');

  const app = await probeBridge();
  if (app.ok) roll.present('Prateek-Term app', `bridge answering on 127.0.0.1:${PORT}, app version ${app.version}`);
  else roll.absent('Prateek-Term app', `nothing answering on 127.0.0.1:${PORT} (${app.why})`,
    'start Prateek-Term and turn MCP on in Settings → AI / MCP. If the app uses another port, set PRATEEK_TERM_PORT for this server to match.');

  let accepted = false;
  if (!tokenPath || !app.ok) {
    roll.skipped('Token accepted', 'needs both the token file and the app');
  } else {
    try {
      const sessions = await bridgeRequest('GET', '/sessions');
      const count = Array.isArray(sessions) ? sessions.length : (sessions?.sessions?.length ?? '?');
      roll.present('Token accepted', `${count} open session(s)`);
      accepted = true;
    } catch (e) {
      roll.absent('Token accepted', e.message,
        'the running app does not accept this token file. Restart Prateek-Term so it rewrites the token, then call roll_call again.');
    }
  }

  let profiles = null;
  if (!accepted) {
    roll.skipped('AI-enabled profiles', 'needs the token to be accepted');
  } else {
    try {
      profiles = await bridgeRequest('GET', '/profiles');
      const names = profiles.slice(0, 8).map((p) => p.name).join(', ') + (profiles.length > 8 ? `, +${profiles.length - 8} more` : '');
      if (profiles.length) roll.present('AI-enabled profiles', `${profiles.length}: ${names}`);
      else roll.absent('AI-enabled profiles', 'none',
        'in Prateek-Term, click the AI chip on a profile in the sidebar to let AI clients use it');
    } catch (e) {
      roll.absent('AI-enabled profiles', e.message, 'see the rows above');
    }
  }

  if (profileName) await probeDevice(`Device "${profileName}"`, profileName, profiles, roll);

  const verdict = missing
    ? `${missing} missing — fix the ABSENT rows above, then call roll_call again.`
    : 'All present. The other tools should work.';
  return `${rows.join('\n')}\n\n${verdict}`;
}

// ── MCP Server ───────────────────────────────────────────────────────────────

const server = new Server(
  { name: 'prateek-term', version: SERVER_VERSION },
  {
    capabilities: {
      tools: {},
    },
  }
);

// ── Tool definitions ─────────────────────────────────────────────────────────

server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: [
    {
      name: 'list_profiles',
      description: 'List connection profiles saved in Prateek-Term that have AI access enabled — i.e. the per-profile AI toggle is on, or the profile was created with aiEnabled: true. Tags do not grant access.',
      inputSchema: { type: 'object', properties: {}, required: [] },
    },
    {
      name: 'list_sessions',
      description: 'List active terminal sessions currently open in Prateek-Term.',
      inputSchema: { type: 'object', properties: {}, required: [] },
    },
    {
      name: 'connect',
      description: 'Open a new terminal session. Use profileName to connect via a saved profile, or specify protocol="local" for a local shell.',
      inputSchema: {
        type: 'object',
        properties: {
          profileName: { type: 'string', description: 'Name of a saved AI-accessible profile (from list_profiles).' },
          protocol:    { type: 'string', enum: ['local', 'ssh', 'serial'], description: 'Protocol for an inline connection. Required when profileName is omitted — there is no default, and omitting both is an error.' },
          host:        { type: 'string', description: 'Hostname for inline SSH (no credentials accepted — use a saved profile instead).' },
          port:        { type: 'number', description: 'SSH port number (default: 22).' },
          serialPort:  { type: 'string', description: 'Serial device path (e.g. /dev/tty.usbserial-0001), with protocol: "serial". Use list_serial_ports to discover available ports.' },
          baudRate:    { type: 'number', description: 'Baud rate for serial connections (default: 115200).' },
        },
        required: [],
      },
    },
    {
      name: 'run_command',
      description: 'Run a shell command in an active session and return its output and exit code. The session must be at a shell prompt.',
      inputSchema: {
        type: 'object',
        properties: {
          session_id: { type: 'string', description: 'Session ID from connect or list_sessions.' },
          command:    { type: 'string', description: 'Shell command to run (e.g. "uname -a" or "cat /etc/os-release").' },
          timeout_ms: { type: 'number', description: 'Max wait time in ms (default: 30000, max: 120000).' },
        },
        required: ['session_id', 'command'],
      },
    },
    {
      name: 'send_input',
      description: 'Send raw input to a session (useful for interactive prompts, Ctrl+C, etc.).',
      inputSchema: {
        type: 'object',
        properties: {
          session_id: { type: 'string', description: 'Session ID.' },
          data:       { type: 'string', description: 'Text to send. Use \\r for Enter, \\x03 for Ctrl+C.' },
        },
        required: ['session_id', 'data'],
      },
    },
    {
      name: 'read_output',
      description: 'Read and clear buffered output from a session since the last read (or since connect). Useful for monitoring interactive sessions.',
      inputSchema: {
        type: 'object',
        properties: {
          session_id: { type: 'string', description: 'Session ID.' },
        },
        required: ['session_id'],
      },
    },
    {
      name: 'disconnect',
      description: 'Close a terminal session.',
      inputSchema: {
        type: 'object',
        properties: {
          session_id: { type: 'string', description: 'Session ID to close.' },
        },
        required: ['session_id'],
      },
    },
    {
      name: 'get_status',
      description: 'Get the current state of a session: idle (at shell prompt), running_command, waiting_for_input (password/confirmation prompt), busy, or disconnected.',
      inputSchema: {
        type: 'object',
        properties: {
          session_id: { type: 'string', description: 'Session ID.' },
        },
        required: ['session_id'],
      },
    },
    {
      name: 'upload_file',
      description: 'Upload a local file to a remote device via SCP. Uses the saved profile credentials (password or key). The file is transferred from the Mac to the remote host.',
      inputSchema: {
        type: 'object',
        properties: {
          profileName: { type: 'string', description: 'Name of a saved AI-accessible SSH profile.' },
          localPath:   { type: 'string', description: 'Absolute path to the local file on the Mac.' },
          remotePath:  { type: 'string', description: 'Destination path on the remote device (e.g. /tmp/file.ipk).' },
          timeout_ms:  { type: 'number', description: 'Max wait time in ms (default: 120000, max: 300000).' },
        },
        required: ['profileName', 'localPath', 'remotePath'],
      },
    },
    {
      name: 'download_file',
      description: 'Download a file from a remote device to the local Mac via SCP. Uses the saved profile credentials.',
      inputSchema: {
        type: 'object',
        properties: {
          profileName: { type: 'string', description: 'Name of a saved AI-accessible SSH profile.' },
          remotePath:  { type: 'string', description: 'Path to the file on the remote device.' },
          localPath:   { type: 'string', description: 'Destination path on the local Mac.' },
          timeout_ms:  { type: 'number', description: 'Max wait time in ms (default: 120000, max: 300000).' },
        },
        required: ['profileName', 'remotePath', 'localPath'],
      },
    },
    {
      name: 'list_serial_ports',
      description: 'List available serial ports on the machine.',
      inputSchema: { type: 'object', properties: {}, required: [] },
    },
    {
      name: 'add_profile',
      description: 'Create and save a new device connection profile in Prateek-Term. The profile is persisted immediately and the sidebar refreshes automatically. Note: aiEnabled defaults to false — set it to true to make the profile accessible to MCP tools.',
      inputSchema: {
        type: 'object',
        properties: {
          name:      { type: 'string',  description: 'Unique display name for the profile (required).' },
          protocol:  { type: 'string',  enum: ['ssh', 'serial', 'local', 'telnet', 'ftp'], description: 'Connection protocol (default: ssh).' },
          host:      { type: 'string',  description: 'Hostname or IP address (required for ssh, telnet, ftp).' },
          port:      { type: 'number',  description: 'Port number (default: 22 for SSH).' },
          username:  { type: 'string',  description: 'Login username.' },
          authType:  { type: 'string',  enum: ['password', 'key', 'none'], description: 'Authentication type (default: password).' },
          password:  { type: 'string',  description: 'Password (stored in plaintext, same as existing profiles).' },
          pemFile:   { type: 'string',  description: 'Absolute path to an identity file (.pem/.key) on the Mac.' },
          tags:      { type: 'array',   items: { type: 'string' }, description: 'Tags for grouping in the sidebar, as names (e.g. ["HOME"]). They do not affect MCP access — use aiEnabled for that.' },
          aiEnabled: { type: 'boolean', description: 'Allow MCP tools to connect via this profile (default: false).' },
        },
        required: ['name'],
      },
    },
    {
      name: 'remove_profile',
      description: 'Delete a saved device profile from Prateek-Term by name. If the profile has active terminal sessions, the call fails unless force is set to true.',
      inputSchema: {
        type: 'object',
        properties: {
          name:  { type: 'string',  description: 'Exact name of the profile to remove.' },
          force: { type: 'boolean', description: 'If true, kill any active sessions for this profile before removing (default: false).' },
        },
        required: ['name'],
      },
    },
    {
      name: 'roll_call',
      description:
        'Self-check: calls every link the other tools depend on and reports each as PRESENT, ABSENT (with the exact fix) or SKIPPED: '
        + 'this MCP server and its version, the auth token file, the Prateek-Term app, whether the app accepts the token, and which profiles '
        + 'have AI access. Pass profileName to also test that the device answers from this computer. Run it first when setting up, '
        + 'and whenever another tool fails.',
      inputSchema: {
        type: 'object',
        properties: {
          profileName: { type: 'string', description: 'Optional: an AI-enabled profile whose host and port should be probed.' },
        },
      },
    },
  ],
}));

// ── Tool call handler ────────────────────────────────────────────────────────

// Tool calls being served right now. run_command can wait up to 120s and upload/download up
// to 300s, so "the file changed" must never become "kill whatever is running".
let inFlight = 0;

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  inFlight += 1;
  try { return await handleToolCall(request); } finally { inFlight -= 1; }
});

async function handleToolCall(request) {
  const { name, arguments: args = {} } = request.params;

  // Replaced on disk? Answer first, then step aside so the client respawns us with
  // the new code. Exiting before replying would reach the caller as a bare transport
  // error with nothing to act on, which is the failure this whole check exists to end.
  // Only when this is the sole call in flight: an agent polling get_status while a long
  // run_command is waiting must not take the long call down with it. The exit itself waits
  // for the server to go idle for the same reason.
  if (inFlight === 1 && selfIsStale()) {
    setTimeout(function exitWhenIdle() {
      if (inFlight === 0) process.exit(0);
      else setTimeout(exitWhenIdle, 250);
    }, 250);
    return {
      content: [{ type: 'text', text: 'Error: the prateek-term MCP server was updated on disk, so this process is exiting to load the new code. Re-run the call. If your client does not reconnect on its own, restart it.' }],
      isError: true,
    };
  }

  // Validate session_id for tools that use it — prevent path traversal in URL construction.
  //
  // The bridge mints two id shapes: numeric PTY ids ("12") and serial ids
  // ("serial-mcp-1795283851368", main.js:2183). A digits-only rule rejected every serial
  // session, so connect and list_sessions advertised an id that no per-session tool would
  // accept — reported as "connect opens a session every other tool says is not found".
  //
  // The guard also runs when session_id is ABSENT. Skipping it then (the old
  // `&& args.session_id`) let `undefined` reach the bridge as a literal path segment, and
  // the 404 that came back blamed the session for what was really a missing argument.
  //
  // ponytail: one character-class check covers both id shapes and still bars "/" and ".".
  const SESSION_TOOLS = ['run_command', 'send_input', 'read_output', 'disconnect', 'get_status'];
  if (SESSION_TOOLS.includes(name)) {
    if (!/^[A-Za-z0-9_-]+$/.test(String(args.session_id ?? ''))) {
      return {
        content: [{ type: 'text', text: `Error: session_id must be an id returned by connect or list_sessions — got ${JSON.stringify(args.session_id)}` }],
        isError: true,
      };
    }
  }

  try {
    switch (name) {

      case 'list_profiles': {
        const profiles = await bridgeRequest('GET', '/profiles');
        if (profiles.length === 0) {
          return textResult('No AI-accessible profiles found. Turn on the AI toggle for a profile in Prateek-Term, or call add_profile with aiEnabled: true. Tagging a profile does not grant access.');
        }
        const summary = profiles.map(p =>
          `• ${p.name} [${p.protocol}] ${p.host ? `→ ${p.username ? p.username + '@' : ''}${p.host}${p.port && p.port !== 22 ? ':' + p.port : ''}` : ''}`
        ).join('\n');
        return textResult(`AI-accessible profiles:\n${summary}`);
      }

      case 'list_sessions': {
        const sessions = await bridgeRequest('GET', '/sessions');
        if (sessions.length === 0) return textResult('No active MCP sessions.');
        return jsonResult(sessions);
      }

      case 'connect': {
        const body = {};
        if (args.profileName) body.profileName = args.profileName;
        if (args.protocol)    body.protocol    = args.protocol;
        if (args.host)        body.host        = args.host;
        if (args.port)        body.port        = args.port;        // SSH: numeric port
        if (args.serialPort)  body.port        = args.serialPort; // Serial: device path (bridge field is also 'port')
        if (args.baudRate)    body.baudRate    = args.baudRate;
        const result = await bridgeRequest('POST', '/sessions', body);
        let msg = `Session opened. ID: ${result.id}`;
        if (result.remoteHostname) msg += `\nConnected to: ${result.remoteHostname} (${result.host})`;
        else if (result.host) msg += `\nTarget: ${result.host}`;
        if (result.warning) msg += `\nWarning: ${result.warning}`;
        msg += `\nUse run_command with session_id="${result.id}" to execute commands.`;
        return textResult(msg);
      }

      case 'run_command': {
        const { session_id, command, timeout_ms } = args;
        const body = { command };
        if (timeout_ms) body.timeout_ms = Math.max(1000, Math.min(Number(timeout_ms) || 30000, 120000));
        const result = await bridgeRequest('POST', `/sessions/${session_id}/run`, body);
        if (result.status === 'waiting_for_input') {
          return textResult(`Status: waiting_for_input\nPrompt: ${result.prompt}\n\nThe command is blocked waiting for input. Use send_input to provide a response.\n\nOutput so far:\n${result.output || '(no output)'}`);
        }
        const out = result.output || '(no output)';
        return textResult(`Exit code: ${result.exitCode}\n\nOutput:\n${out}`);
      }

      case 'send_input': {
        const { session_id, data } = args;
        await bridgeRequest('POST', `/sessions/${session_id}/input`, { data });
        return textResult('Input sent.');
      }

      case 'read_output': {
        const { session_id } = args;
        const result = await bridgeRequest('GET', `/sessions/${session_id}/output`);
        return textResult(result.output || '(no buffered output)');
      }

      case 'disconnect': {
        const { session_id } = args;
        await bridgeRequest('DELETE', `/sessions/${session_id}`);
        return textResult(`Session ${session_id} closed.`);
      }

      case 'get_status': {
        const { session_id } = args;
        const result = await bridgeRequest('GET', `/sessions/${session_id}/status`);
        let msg = `Session ${session_id}: ${result.state}`;
        if (result.prompt) msg += `\nPrompt: ${result.prompt}`;
        if (result.pendingCommands > 0) msg += `\nPending commands: ${result.pendingCommands}`;
        if (!result.alive) msg += '\n(Session process has exited)';
        return textResult(msg);
      }

      case 'upload_file': {
        const { profileName, localPath, remotePath, timeout_ms } = args;
        const clampedTimeout = timeout_ms ? Math.max(5000, Math.min(Number(timeout_ms) || 120000, 300000)) : undefined;
        const result = await bridgeRequest('POST', '/upload', { profileName, localPath, remotePath, timeout_ms: clampedTimeout });
        if (result.ok) {
          return textResult(`File uploaded successfully.\n${localPath} → ${profileName}:${remotePath}\n\nOutput:\n${result.output || '(no output)'}`);
        }
        return textResult(`Upload failed.\n\nOutput:\n${result.output || '(no output)'}`);
      }

      case 'download_file': {
        const { profileName, remotePath, localPath, timeout_ms } = args;
        const clampedTimeout = timeout_ms ? Math.max(5000, Math.min(Number(timeout_ms) || 120000, 300000)) : undefined;
        const result = await bridgeRequest('POST', '/download', { profileName, remotePath, localPath, timeout_ms: clampedTimeout });
        if (result.ok) {
          return textResult(`File downloaded successfully.\n${profileName}:${remotePath} → ${localPath}\n\nOutput:\n${result.output || '(no output)'}`);
        }
        return textResult(`Download failed.\n\nOutput:\n${result.output || '(no output)'}`);
      }

      case 'list_serial_ports': {
        const ports = await bridgeRequest('GET', '/serial-ports');
        if (ports.length === 0) return textResult('No serial ports found.');
        const summary = ports.map(p => `• ${p.path}${p.manufacturer ? ` (${p.manufacturer})` : ''}`).join('\n');
        return textResult(`Available serial ports:\n${summary}`);
      }

      case 'add_profile': {
        const { name, protocol, host, port, username, authType, password, pemFile, tags, aiEnabled } = args;
        const body = { name, protocol, host, port, username, authType, password, pemFile, tags, aiEnabled };
        // Strip undefined keys so bridge uses its own defaults
        Object.keys(body).forEach(k => body[k] === undefined && delete body[k]);
        const result = await bridgeRequest('POST', '/profiles', body);
        const p = result.profile;
        let msg = `Profile '${p.name}' created.`;
        msg += `\nProtocol: ${p.protocol}`;
        if (p.host) msg += `  Host: ${p.username ? p.username + '@' : ''}${p.host}${p.port && p.port !== 22 ? ':' + p.port : ''}`;
        msg += `\nAI-accessible: ${p.aiEnabled ? 'yes' : 'no (set aiEnabled:true to allow MCP access)'}`;
        return textResult(msg);
      }

      case 'remove_profile': {
        const { name, force } = args;
        const result = await bridgeRequest('DELETE', `/profiles/${encodeURIComponent(name)}`, force ? { force: true } : {});
        return textResult(`Profile '${result.removed.name}' removed.`);
      }

      case 'roll_call':
        return textResult(await rollCall(args.profileName));

      default:
        return textResult(`Unknown tool: ${name}`);
    }
  } catch (err) {
    return { content: [{ type: 'text', text: `Error: ${err.message}` }], isError: true };
  }
}

// ── Start ─────────────────────────────────────────────────────────────────────

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  // Log to stderr (stdout is reserved for MCP JSON-RPC)
  process.stderr.write(`[prateek-term MCP] ready (version ${SERVER_VERSION})\n`);
}

main().catch((err) => {
  process.stderr.write(`[prateek-term MCP] fatal: ${err.message}\n`);
  process.exit(1);
});
