#!/usr/bin/env node
'use strict';
/**
 * prateek-term-mcp — the Prateek-Term server's devices as MCP tools for Claude
 * Code (or any stdio MCP client). Installed by install.sh next to this file.
 *
 * It forwards each MCP message (one JSON-RPC message per line on stdin) to the
 * server's MCP endpoint and writes the reply to stdout. Every request goes
 * through the endpoint's Cloudflare Access application as YOU:
 *   - people: your normal Access sign-in. The first call runs
 *     `cloudflared access login`, which opens the browser; cloudflared caches
 *     the token and this sends it as the cf-access-token header.
 *   - headless runners: set CF_ACCESS_CLIENT_ID and CF_ACCESS_CLIENT_SECRET
 *     (an Access service token, linked to a person on the server).
 * Problems you can fix come back as the tool call's error, saying how.
 *
 * Settings (environment): PRATEEK_TERM_MCP_URL (default https://mcp.prateek.uk),
 * PRATEEK_TERM_CLOUDFLARED (path to cloudflared, default from PATH).
 * No dependencies: Node 18+ (global fetch).
 */

const { spawn } = require('child_process');
const readline = require('readline');

const VERSION = '0.1.0';
const DEFAULT_URL = 'https://mcp.prateek.uk';
const LOGIN_TIMEOUT_MS = 180000;
const TOKEN_TIMEOUT_MS = 15000;
const JWT_RE = /^[\w-]+\.[\w-]+\.[\w-]+$/;

class SetupError extends Error {}

function installHint() {
  if (process.platform === 'darwin') return 'brew install cloudflared';
  if (process.platform === 'win32') return 'winget install --id Cloudflare.cloudflared';
  return 'see https://pkg.cloudflare.com/index.html (Debian/Ubuntu: add the repo, then sudo apt install cloudflared)';
}

/** Run cloudflared; resolves {code, stdout} (stdout and stderr together). Rejects only if it cannot start. */
function runCloudflared(args, { timeoutMs = TOKEN_TIMEOUT_MS, env = process.env } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(env.PRATEEK_TERM_CLOUDFLARED || 'cloudflared', args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { out += d; });
    const timer = setTimeout(() => child.kill(), timeoutMs);
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => { clearTimeout(timer); resolve({ code, stdout: out }); });
  });
}

/**
 * The headers that get a request through Cloudflare Access. A service token
 * from the environment wins; otherwise the person's cached sign-in, signing in
 * through the browser first when there is none (or when refresh is asked for).
 */
async function accessHeaders({ url, env = process.env, run, refresh = false }) {
  if (env.CF_ACCESS_CLIENT_ID && env.CF_ACCESS_CLIENT_SECRET) {
    return { 'CF-Access-Client-Id': env.CF_ACCESS_CLIENT_ID, 'CF-Access-Client-Secret': env.CF_ACCESS_CLIENT_SECRET };
  }
  const token = async () => {
    const r = await run(['access', 'token', `-app=${url}`], { timeoutMs: TOKEN_TIMEOUT_MS });
    const t = String(r.stdout || '').trim();
    return r.code === 0 && JWT_RE.test(t) ? t : null;
  };
  try {
    let t = refresh ? null : await token();
    if (t) return { 'cf-access-token': t };
    const login = await run(['access', 'login', url], { timeoutMs: LOGIN_TIMEOUT_MS });
    t = await token();
    if (t) return { 'cf-access-token': t };
    const link = /https:\/\/\S*cloudflareaccess\.com\S*/.exec(String(login.stdout || ''));
    throw new SetupError(`Cloudflare sign-in for ${new URL(url).host} did not complete.\n`
      + (link ? `- Open this link to sign in, then retry: ${link[0]}\n` : '- A browser tab should have opened for the sign-in; finish it and retry.\n')
      + '- If the page said you do not have access, ask the server\'s owner to add your email to its Access policy.');
  } catch (e) {
    if (e.code === 'ENOENT') throw new SetupError(`cloudflared is not installed (it does the Cloudflare sign-in). Install it: ${installHint()}`);
    throw e;
  }
}

/** One JSON-RPC message from an HTTP reply: JSON, or the last data: line of an event stream. */
function parseReply(type, body) {
  if (/text\/event-stream/.test(type)) {
    const data = body.split(/\r?\n/).filter((l) => l.startsWith('data:')).pop();
    return data ? JSON.parse(data.slice(5)) : null;
  }
  return JSON.parse(body);
}

/**
 * POST one message to the endpoint. Resolves to the reply, or null for a
 * notification. A redirect means the sign-in expired: sign in again once.
 */
async function forward(message, { url, headers, fetch = globalThis.fetch, retried = false }) {
  let res;
  try {
    res = await fetch(url, {
      method: 'POST',
      redirect: 'manual',
      headers: {
        ...(await headers({ refresh: retried })),
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
        'user-agent': `prateek-term-mcp/${VERSION}`,
      },
      body: JSON.stringify(message),
    });
  } catch (e) {
    if (e instanceof SetupError) throw e;
    throw new SetupError(`Cannot reach ${new URL(url).host} (${e.cause ? e.cause.message : e.message}). Check your internet connection.`);
  }
  const type = res.headers.get('content-type') || '';
  if (res.status >= 300 && res.status < 400) {
    if (retried) throw new SetupError(`Cloudflare Access keeps sending you to sign in. Run \`cloudflared access login ${url}\` and retry.`);
    return forward(message, { url, headers, fetch, retried: true });
  }
  if (res.status === 202 || res.status === 204) return null;
  const body = await res.text();
  if (res.status === 403 && /html/.test(type)) {
    throw new SetupError(`Cloudflare Access refused this request to ${new URL(url).host}. You (or this service token) are not allowed by its access policy; ask the server's owner to add you.`);
  }
  if (res.status >= 400 && !/json|event-stream/.test(type)) throw new SetupError(body.trim().slice(0, 500) || `HTTP ${res.status}`);
  return parseReply(type, body);
}

/** Handle one line of stdin: forward it, write the reply (or a JSON-RPC error for a request). */
async function handleLine(line, { url, headers, fetch, write }) {
  let message;
  try { message = JSON.parse(line); } catch { return; }
  if (!message || typeof message !== 'object') return;
  const isRequest = message.id !== undefined && message.id !== null;
  try {
    const reply = await forward(message, { url, headers, fetch });
    if (isRequest && reply) write(reply);
  } catch (e) {
    if (isRequest) write({ jsonrpc: '2.0', id: message.id, error: { code: -32000, message: e.message } });
    else process.stderr.write(`[prateek-term-mcp] ${e.message}\n`);
  }
}

function main() {
  const url = process.env.PRATEEK_TERM_MCP_URL || DEFAULT_URL;
  const run = (args, opts) => runCloudflared(args, { ...opts, env: process.env });
  // One sign-in at a time: parallel calls must not each open a browser login.
  let pending = null;
  const headers = ({ refresh } = {}) => {
    if (!pending) pending = accessHeaders({ url, run, refresh }).finally(() => { pending = null; });
    return pending;
  };
  const write = (m) => process.stdout.write(`${JSON.stringify(m)}\n`);
  readline.createInterface({ input: process.stdin }).on('line', (line) => {
    if (line.trim()) handleLine(line, { url, headers, write });
  });
  process.stderr.write(`[prateek-term-mcp] ${VERSION} → ${url}\n`);
}

module.exports = { accessHeaders, forward, handleLine, parseReply, SetupError, VERSION };

if (require.main === module) main();
