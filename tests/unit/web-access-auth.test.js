'use strict';
/**
 * Who is this browser? Cloudflare Access signs a JWT for every request it lets
 * through (Cf-Access-Jwt-Assertion). The web server trusts only a token whose
 * signature checks against the team's public keys, for this application's
 * audience, from this team's issuer, unexpired, and carrying a person's email.
 * Everything else is refused — the server binds to loopback behind the tunnel,
 * but it must not rely on that alone.
 */

const crypto = require('crypto');
const { verifyAccessJwt } = require('../../src/web/access-auth');

const TEAM = 'https://dabdemo.cloudflareaccess.com';
const AUD = 'aud-tag-for-term';
const NOW = 1_800_000_000;

const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'RS256' };
const KEYS = [jwk];

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
function sign(payload, { kid = 'k1', key = privateKey } = {}) {
  const head = b64({ alg: 'RS256', kid, typ: 'JWT' });
  const body = b64(payload);
  const sig = crypto.sign('RSA-SHA256', Buffer.from(`${head}.${body}`), key).toString('base64url');
  return `${head}.${body}.${sig}`;
}
const good = (over = {}) => ({ aud: [AUD], iss: TEAM, email: 'you@example.com', exp: NOW + 60, nbf: NOW - 60, iat: NOW - 60, ...over });
const verify = (token, over = {}) => verifyAccessJwt(token, { keys: KEYS, aud: AUD, issuer: TEAM, now: NOW, ...over });

describe('verifyAccessJwt', () => {
  test('a properly signed token for this app yields the person\'s email', () => {
    expect(verify(sign(good()))).toEqual({ ok: true, email: 'you@example.com' });
  });

  test('aud may be a plain string as well as an array', () => {
    expect(verify(sign(good({ aud: AUD })))).toEqual({ ok: true, email: 'you@example.com' });
  });

  test('a tampered payload is refused', () => {
    const [h, , s] = sign(good()).split('.');
    const forged = `${h}.${b64(good({ email: 'admin@example.com' }))}.${s}`;
    expect(verify(forged).ok).toBe(false);
  });

  test('a token signed by some other key is refused', () => {
    const other = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey;
    expect(verify(sign(good(), { key: other })).ok).toBe(false);
  });

  test('an unknown key id is refused', () => {
    expect(verify(sign(good(), { kid: 'nope' }))).toMatchObject({ ok: false, reason: expect.stringMatching(/key/i) });
  });

  test('another application\'s audience is refused', () => {
    expect(verify(sign(good({ aud: ['some-other-app'] }))).ok).toBe(false);
  });

  test('another team\'s issuer is refused', () => {
    expect(verify(sign(good({ iss: 'https://evil.cloudflareaccess.com' }))).ok).toBe(false);
  });

  test('an expired or not-yet-valid token is refused', () => {
    expect(verify(sign(good({ exp: NOW - 1 }))).ok).toBe(false);
    expect(verify(sign(good({ nbf: NOW + 120 }))).ok).toBe(false);
  });

  test('a token without a person\'s email (a service token) is refused for the browser', () => {
    expect(verify(sign(good({ email: undefined, common_name: 'svc.access' }))).ok).toBe(false);
  });

  test('garbage, a missing token, or alg "none" never throws and never passes', () => {
    for (const t of [undefined, '', 'a.b', 'x.y.z', `${b64({ alg: 'none', kid: 'k1' })}.${b64(good())}.`]) {
      expect(verify(t).ok).toBe(false);
    }
  });
});
