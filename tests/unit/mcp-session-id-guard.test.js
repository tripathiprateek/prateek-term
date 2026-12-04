'use strict';
/**
 * Every session id the bridge hands out must survive the MCP guard that stands in
 * front of the five per-session tools.
 *
 * Reported twice as "connect opens a session that every other session tool reports
 * as Session not found", and blamed on a numeric-vs-string key mismatch, then on two
 * separate session registries. Both were wrong — there is one registry, keyed by
 * string — but the symptom was real and the cause was ours: the guard in server.js
 * tested `/^\d+$/`, and serial sessions are minted as `serial-mcp-<epoch>`
 * (main.js). connect returned that id, list_sessions listed it, and all five
 * per-session tools then refused it. The reporter never reached the bridge at all.
 *
 * The same four lines hid a second fault. The guard was wrapped in
 * `&& args.session_id`, so an ABSENT id skipped validation entirely and sailed into
 * `/sessions/${undefined}/status`. The bridge answered "Session not found" — blaming
 * the session for a missing argument, and sending the reporter hunting for an
 * eviction bug that did not exist.
 *
 * server.js opens a stdio transport at import time, so it cannot be required here.
 * These tests lift the real regex out of the real file and exercise it, rather than
 * asserting that some particular text appears — a grep would pass against a regex
 * that still rejected serial ids.
 */

const fs = require('fs');
const path = require('path');

const SERVER_SRC = path.join(__dirname, '../../src/mcp/server.js');
const MAIN_SRC = path.join(__dirname, '../../src/main/main.js');

/** The guard's actual regex, lifted from the line that applies it. */
function guardPattern(source) {
  const line = source.split('\n').find((l) => l.includes('.test(String(args.session_id'));
  if (!line) throw new Error('no session_id guard found in server.js');
  const m = /!(\/.+?\/)\.test\(/.exec(line);
  if (!m) throw new Error(`could not read the guard regex from: ${line.trim()}`);
  return new RegExp(m[1].slice(1, -1));
}

/** What the guard actually receives for a given argument value. */
function coerce(source, value) {
  const line = source.split('\n').find((l) => l.includes('.test(String(args.session_id'));
  // `String(args.session_id ?? '')` turns a missing id into '' so the regex can reject it;
  // a bare `String(args.session_id)` would yield the string "undefined" instead.
  const nullishCoalesced = /\?\?\s*''\s*\)/.test(line);
  if (value === undefined || value === null) return nullishCoalesced ? '' : String(value);
  return String(value);
}

describe('the MCP session_id guard accepts every id the bridge mints', () => {
  let source, re;

  beforeAll(() => {
    source = fs.readFileSync(SERVER_SRC, 'utf8');
    re = guardPattern(source);
  });

  test('a numeric PTY id passes', () => {
    expect(re.test('12')).toBe(true);
    expect(re.test('1')).toBe(true);
    expect(re.test('99999')).toBe(true);
  });

  test('a serial id passes — the exact shape that was reported broken', () => {
    expect(re.test('serial-mcp-1795283851368')).toBe(true);
  });

  test('the serial id format main.js mints still satisfies the guard', () => {
    // Cross-file contract: this is the pairing the original bug broke. If either
    // side changes its id alphabet, this fails rather than stranding serial users.
    const main = fs.readFileSync(MAIN_SRC, 'utf8');
    const m = /`(serial-mcp-)\$\{Date\.now\(\)\}`/.exec(main);
    expect(m).not.toBeNull();
    expect(re.test(`${m[1]}${1795283851368}`)).toBe(true);
  });
});

describe('the guard still refuses what it was written to refuse', () => {
  let source, re;

  beforeAll(() => {
    source = fs.readFileSync(SERVER_SRC, 'utf8');
    re = guardPattern(source);
  });

  test('path traversal cannot reach the URL template', () => {
    for (const evil of ['../profiles', '1/../../profiles', 'a/b', '..', './1', '1%2f..']) {
      expect(re.test(evil)).toBe(false);
    }
  });

  test('a dot is refused, so no id can walk the path', () => {
    expect(re.test('serial.mcp.1')).toBe(false);
  });
});

describe('a missing session_id reports itself instead of becoming a path segment', () => {
  let source, re;

  beforeAll(() => {
    source = fs.readFileSync(SERVER_SRC, 'utf8');
    re = guardPattern(source);
  });

  test('the guard is not skipped when the id is absent', () => {
    // The regression: `if (SESSION_TOOLS.includes(name) && args.session_id)` let an
    // absent id through untouched. Nothing may gate the guard on the id's truthiness.
    const guardLine = source
      .split('\n')
      .find((l) => l.includes('SESSION_TOOLS.includes(name)'));
    expect(guardLine).toBeDefined();
    expect(guardLine).not.toMatch(/&&\s*args\.session_id/);
  });

  test('an absent id is coerced to something the guard rejects, not to "undefined"', () => {
    expect(re.test(coerce(source, undefined))).toBe(false);
    expect(re.test(coerce(source, null))).toBe(false);
    expect(re.test('')).toBe(false);
    // The literal string the old code sent to the bridge must never pass as an id.
    expect(coerce(source, undefined)).not.toBe('undefined');
  });

  test('the rejection names the argument and shows what arrived', () => {
    const msg = source
      .split('\n')
      .find((l) => l.includes('Error: session_id must be'));
    expect(msg).toBeDefined();
    // Echo the offending value, or the caller cannot tell "absent" from "malformed".
    expect(msg).toContain('JSON.stringify(args.session_id)');
    // Must not claim the session is missing — that was the misdirection.
    expect(msg).not.toMatch(/not found/i);
  });
});

describe('the guard covers every tool that interpolates a session id', () => {
  test('each per-session URL template is behind the guard', () => {
    const source = fs.readFileSync(SERVER_SRC, 'utf8');
    const guarded = /SESSION_TOOLS\s*=\s*\[([^\]]*)\]/.exec(source);
    expect(guarded).not.toBeNull();
    const list = guarded[1].match(/'([^']+)'/g).map((s) => s.replace(/'/g, ''));

    // Derive the real set from the code: every tool whose handler builds a
    // /sessions/${session_id} URL. A new one added without guarding fails here.
    const interpolating = [...source.matchAll(/case '([a-z_]+)':[\s\S]{0,400}?\/sessions\/\$\{session_id\}/g)]
      .map((m) => m[1]);

    expect(interpolating.length).toBeGreaterThan(0);
    for (const tool of interpolating) expect(list).toContain(tool);
  });
});
