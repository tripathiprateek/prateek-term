'use strict';
/**
 * Who is this browser? Cloudflare Access identity for the web server.
 *
 * Every request Access lets through carries a JWT (header Cf-Access-Jwt-Assertion,
 * and the CF_Authorization cookie) signed with the team's keys, published at
 * https://<team>.cloudflareaccess.com/cdn-cgi/access/certs. The server binds to
 * loopback behind the tunnel, but it does not rely on that alone: it checks the
 * signature, this application's audience, the team's issuer, the expiry, and
 * that the token belongs to a person (has an email). Service tokens are refused
 * unless the caller passes allowService — only the MCP endpoint does.
 */

const crypto = require('crypto');
const https = require('https');

const NBF_SKEW_S = 30;

const decodePart = (part) => JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));

/**
 * With allowService (the MCP endpoint only), a token without an email is
 * accepted as a service identity named by its common_name (a service token's
 * Client ID). Unconfirmed against a live token: when neither field is present
 * the refusal names the claims that were (never their values).
 * @returns {{ok: true, email: string} | {ok: true, service: string} | {ok: false, reason: string}}  never throws
 */
function verifyAccessJwt(token, { keys, aud, issuer, now = Math.floor(Date.now() / 1000), allowService = false }) {
  try {
    const parts = String(token || '').split('.');
    if (parts.length !== 3 || !parts[2]) return { ok: false, reason: 'not a signed JWT' };
    const [head, body, sig] = parts;
    const header = decodePart(head);
    if (header.alg !== 'RS256') return { ok: false, reason: `unsupported alg ${header.alg}` };
    const jwk = (keys || []).find((k) => k.kid === header.kid);
    if (!jwk) return { ok: false, reason: 'unknown signing key' };
    const publicKey = crypto.createPublicKey({ key: jwk, format: 'jwk' });
    if (!crypto.verify('RSA-SHA256', Buffer.from(`${head}.${body}`), publicKey, Buffer.from(sig, 'base64url'))) {
      return { ok: false, reason: 'bad signature' };
    }
    const claims = decodePart(body);
    const auds = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
    if (!auds.includes(aud)) return { ok: false, reason: 'wrong audience' };
    if (claims.iss !== issuer) return { ok: false, reason: 'wrong issuer' };
    if (typeof claims.exp !== 'number' || claims.exp <= now) return { ok: false, reason: 'expired' };
    if (typeof claims.nbf === 'number' && claims.nbf > now + NBF_SKEW_S) return { ok: false, reason: 'not valid yet' };
    if (typeof claims.email === 'string' && claims.email.includes('@')) {
      return { ok: true, email: claims.email.toLowerCase() };
    }
    if (!allowService) return { ok: false, reason: 'not a person (no email) — service tokens cannot use the browser' };
    if (typeof claims.common_name === 'string' && claims.common_name) return { ok: true, service: claims.common_name };
    return { ok: false, reason: `no email or common_name in the token (claims: ${Object.keys(claims).sort().join(', ')})` };
  } catch (e) {
    return { ok: false, reason: `unreadable token (${e.message})` };
  }
}

function getJson(url, timeoutMs = 8000) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { timeout: timeoutMs }, (res) => {
      let data = '';
      res.on('data', (c) => { data += c; });
      res.on('end', () => {
        if (res.statusCode !== 200) return reject(new Error(`${url} answered HTTP ${res.statusCode}`));
        try { return resolve(JSON.parse(data)); } catch { return reject(new Error(`${url} did not return JSON`)); }
      });
    });
    req.on('timeout', () => req.destroy(new Error(`${url} timed out`)));
    req.on('error', reject);
  });
}

/**
 * The team's signing keys, cached; refetched on demand when a new key id appears (rotation).
 * A forced refetch happens at most once per minRefetchMs (counted from the last forced attempt, failed or not),
 * and concurrent callers share one fetch: a stream of tokens with made-up key ids cannot make the hub
 * hammer Cloudflare. A real rotation still refetches at once; only a second unknown id within the window waits.
 */
function createKeySource(teamDomain, { ttlMs = 60 * 60 * 1000, minRefetchMs = 30 * 1000, fetchJson = getJson } = {}) {
  let cache = null;
  let fetchedAt = 0;
  let forcedAt = -Infinity;
  let inflight = null;
  const fetchKeys = () => {
    if (!inflight) {
      inflight = fetchJson(`https://${teamDomain}/cdn-cgi/access/certs`)
        .then((doc) => { cache = Array.isArray(doc.keys) ? doc.keys : []; fetchedAt = Date.now(); return cache; })
        .finally(() => { inflight = null; });
    }
    return inflight;
  };
  return async function keys(force = false) {
    if (!cache) return fetchKeys();
    if (!force) return Date.now() - fetchedAt < ttlMs ? cache : fetchKeys();
    if (Date.now() - forcedAt < minRefetchMs) return cache;
    forcedAt = Date.now();
    return fetchKeys();
  };
}

function tokenFrom(req) {
  const header = req.headers['cf-access-jwt-assertion'];
  if (header) return header;
  const m = /(?:^|;\s*)CF_Authorization=([^;]+)/.exec(req.headers.cookie || '');
  return m ? m[1] : null;
}

/** Identify the person behind a request (HTTP or WebSocket upgrade). */
async function identify(req, { keySource, aud, issuer, allowService = false }) {
  const token = tokenFrom(req);
  let result = verifyAccessJwt(token, { keys: await keySource(), aud, issuer, allowService });
  if (!result.ok && result.reason === 'unknown signing key') {
    result = verifyAccessJwt(token, { keys: await keySource(true), aud, issuer, allowService });
  }
  return result;
}

module.exports = { verifyAccessJwt, createKeySource, identify };
