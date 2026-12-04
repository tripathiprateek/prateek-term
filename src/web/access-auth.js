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
 * here — the browser is for people; agents get their own endpoint later.
 */

const crypto = require('crypto');
const https = require('https');

const NBF_SKEW_S = 30;

const decodePart = (part) => JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));

/**
 * @returns {{ok: true, email: string} | {ok: false, reason: string}}  never throws
 */
function verifyAccessJwt(token, { keys, aud, issuer, now = Math.floor(Date.now() / 1000) }) {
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
    if (typeof claims.email !== 'string' || !claims.email.includes('@')) {
      return { ok: false, reason: 'not a person (no email) — service tokens cannot use the browser' };
    }
    return { ok: true, email: claims.email.toLowerCase() };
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

/** The team's signing keys, cached; refetched on demand when a new key id appears (rotation). */
function createKeySource(teamDomain, { ttlMs = 60 * 60 * 1000, fetchJson = getJson } = {}) {
  let cache = null;
  let fetchedAt = 0;
  return async function keys(force = false) {
    if (!force && cache && Date.now() - fetchedAt < ttlMs) return cache;
    const doc = await fetchJson(`https://${teamDomain}/cdn-cgi/access/certs`);
    cache = Array.isArray(doc.keys) ? doc.keys : [];
    fetchedAt = Date.now();
    return cache;
  };
}

function tokenFrom(req) {
  const header = req.headers['cf-access-jwt-assertion'];
  if (header) return header;
  const m = /(?:^|;\s*)CF_Authorization=([^;]+)/.exec(req.headers.cookie || '');
  return m ? m[1] : null;
}

/** Identify the person behind a request (HTTP or WebSocket upgrade). */
async function identify(req, { keySource, aud, issuer }) {
  const token = tokenFrom(req);
  let result = verifyAccessJwt(token, { keys: await keySource(), aud, issuer });
  if (!result.ok && result.reason === 'unknown signing key') {
    result = verifyAccessJwt(token, { keys: await keySource(true), aud, issuer });
  }
  return result;
}

module.exports = { verifyAccessJwt, createKeySource, identify };
