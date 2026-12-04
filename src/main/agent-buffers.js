'use strict';
/**
 * The output side of an AI agent's terminal session: a ring buffer per session,
 * run-a-command-and-read-its-exit-code (a unique printf marker after the
 * command), waiting for a shell prompt, and the session's state.
 *
 * Moved out of http-bridge.js so the desktop bridge (one instance) and the web
 * server's MCP endpoint (one instance per signed-in person) share it.
 */

const crypto = require('crypto');

const OUTPUT_BUF_MAX = 64 * 1024; // 64 KB ring-buffer per session
// DONE marker typed after a command to detect completion. Printable ASCII only:
// null/control bytes are stripped by the PTY layer.
const DONE_PREFIX = 'MTERM_DONE_';
const DONE_SUFFIX = '_MTERM_END';
// A prompt that wants an answer: a password, a host-key question, a confirmation.
const INPUT_PROMPT_RE = /(?:password|passphrase|yes\/no|continue connecting|Enter|confirm).*[:?]\s*$/i;
const SHELL_PROMPT_RE = /[$#>]\s*$/m;

/**
 * The line the cursor is on. State is read from it alone: a prompt further up
 * has already been answered (matching anywhere in the tail kept reporting
 * waiting_for_input after a yes/no was answered, and idle mid-command).
 */
const lastLine = (buf) => buf.slice(-512).split(/\r?\n/).pop();

function stripAnsi(str) {
  // eslint-disable-next-line no-control-regex
  return str.replace(/\x1b\[[0-9;?]*[a-zA-Z]/g, '')  // CSI sequences (includes ?2004h/l bracket paste)
    .replace(/\x1b\][^\x07]*\x07/g, '')               // OSC sequences
    .replace(/\x1b[()][0-9A-B]/g, '')                  // character set sequences
    .replace(/[\x00-\x08\x0e-\x1f\x7f]/g, '');        // control characters
}

/**
 * The first marker occurrence followed by an exit code. Earlier occurrences are
 * the shell echoing the command line back, which has `%d` where the code goes.
 * @returns {{output: string, exitCode: number, consumed: number} | null}
 */
function findDone(buf, marker) {
  let searchFrom = 0;
  let idx;
  while ((idx = buf.indexOf(marker, searchFrom)) !== -1) {
    const codeMatch = buf.slice(idx + marker.length).match(/^(\d+)_MTERM_END/);
    if (codeMatch) {
      return { output: buf.slice(0, idx), exitCode: parseInt(codeMatch[1], 10), consumed: idx + marker.length + codeMatch[0].length };
    }
    searchFrom = idx + marker.length;
  }
  return null;
}

function createAgentBuffers() {
  // Map<sessionId, { buf: string, waiters: Array<{resolve, reject, marker}>, exitCode?, closedAt? }>
  const outputBuffers = new Map();

  function ensureBuf(id) {
    const key = String(id);
    if (!outputBuffers.has(key)) outputBuffers.set(key, { buf: '', waiters: [] });
    return outputBuffers.get(key);
  }

  /** Record a PTY's exit code so a transfer can be judged on it. */
  function noteExit(id, exitCode) {
    const entry = outputBuffers.get(String(id));
    if (entry) entry.exitCode = exitCode;
  }

  function appendOutput(id, data) {
    const entry = outputBuffers.get(String(id));
    if (!entry) return; // not an agent's session
    entry.buf = (entry.buf + data).slice(-OUTPUT_BUF_MAX);
    for (let i = entry.waiters.length - 1; i >= 0; i--) {
      const w = entry.waiters[i];
      const done = findDone(entry.buf, w.marker);
      if (!done) continue;
      entry.buf = entry.buf.slice(done.consumed);
      entry.waiters.splice(i, 1);
      w.resolve({ output: stripAnsi(done.output), exitCode: done.exitCode });
    }
  }

  /** The command line to type, and the marker its exit code will follow. */
  function wrapCommand(cmd) {
    const marker = `${DONE_PREFIX}${crypto.randomBytes(4).toString('hex')}:`;
    return { marker, wrapped: `${cmd} ; printf '${marker}%d${DONE_SUFFIX}' $?\r` };
  }

  /** Resolve once the buffer shows a shell prompt ($, #, >), or after timeoutMs regardless. */
  function waitForPrompt(id, timeoutMs) {
    return new Promise((resolve) => {
      const entry = ensureBuf(id);
      if (SHELL_PROMPT_RE.test(entry.buf)) { resolve(); return; }
      const interval = setInterval(() => {
        if (SHELL_PROMPT_RE.test(entry.buf)) { clearInterval(interval); clearTimeout(timer); resolve(); }
      }, 200);
      const timer = setTimeout(() => { clearInterval(interval); resolve(); }, timeoutMs);
    });
  }

  /**
   * The output and exit code of the command whose marker this is. On timeout:
   * waiting_for_input if the tail is a prompt wanting an answer, else an error.
   */
  function waitForDone(id, marker, timeoutMs) {
    return new Promise((resolve, reject) => {
      const entry = ensureBuf(id);
      const done = findDone(entry.buf, marker);
      if (done) {
        entry.buf = entry.buf.slice(done.consumed);
        resolve({ output: stripAnsi(done.output), exitCode: done.exitCode });
        return;
      }
      const w = { marker, resolve: null, reject: null };
      const timer = setTimeout(() => {
        const pos = entry.waiters.indexOf(w);
        if (pos !== -1) entry.waiters.splice(pos, 1);
        const line = lastLine(entry.buf);
        if (INPUT_PROMPT_RE.test(line)) {
          resolve({ output: stripAnsi(entry.buf), exitCode: -1, status: 'waiting_for_input', prompt: line.match(INPUT_PROMPT_RE)[0].trim() });
        } else {
          reject(new Error('run_command timed out'));
        }
      }, timeoutMs);
      w.resolve = (val) => { clearTimeout(timer); resolve(val); };
      w.reject = (err) => { clearTimeout(timer); reject(err); };
      entry.waiters.push(w);
    });
  }

  /** disconnected | waiting_for_input | running_command | idle | busy, from the buffer's tail. */
  function sessionState(id, alive) {
    const entry = ensureBuf(id);
    const line = lastLine(entry.buf);
    const base = { id: String(id), alive, prompt: null, pendingCommands: entry.waiters.length };
    if (!alive) return { ...base, state: 'disconnected' };
    if (INPUT_PROMPT_RE.test(line)) return { ...base, state: 'waiting_for_input', prompt: line.match(INPUT_PROMPT_RE)[0].trim() };
    if (entry.waiters.length > 0) return { ...base, state: 'running_command' };
    if (SHELL_PROMPT_RE.test(line)) return { ...base, state: 'idle' };
    return { ...base, state: 'busy' };
  }

  /** Buffered output since the last read, then cleared. */
  function takeOutput(id) {
    const entry = ensureBuf(id);
    const output = stripAnsi(entry.buf);
    entry.buf = '';
    return output;
  }

  return { outputBuffers, ensureBuf, noteExit, appendOutput, wrapCommand, waitForPrompt, waitForDone, sessionState, takeOutput };
}

module.exports = { createAgentBuffers, stripAnsi, DONE_PREFIX, DONE_SUFFIX, OUTPUT_BUF_MAX };
