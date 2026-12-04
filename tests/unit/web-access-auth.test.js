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

describe('service tokens (the MCP endpoint only)', () => {
  const svc = () => { const c = good({ common_name: 'abc123.access' }); delete c.email; return c; };

  test('refused by default: the browser is for people', () => {
    expect(verify(sign(svc()))).toMatchObject({ ok: false, reason: expect.stringMatching(/service token/) });
  });

  test('with allowService, a signed token without email is identified by its common_name', () => {
    expect(verify(sign(svc()), { allowService: true })).toEqual({ ok: true, service: 'abc123.access' });
  });

  test('a person is still a person with allowService', () => {
    expect(verify(sign(good()), { allowService: true })).toEqual({ ok: true, email: 'you@example.com' });
  });

  test('neither email nor common_name: refused, naming the claims it did have (not their values)', () => {
    const c = svc(); delete c.common_name; c.sub = 'secret-ish-value';
    const r = verify(sign(c), { allowService: true });
    expect(r.ok).toBe(false);
    expect(r.reason).toMatch(/claims: .*sub/);
    expect(r.reason).not.toMatch(/secret-ish-value/);
  });

  test('signature, audience and expiry still apply to service tokens', () => {
    expect(verify(sign(svc(), { kid: 'nope' }), { allowService: true }).ok).toBe(false);
    expect(verify(sign({ ...svc(), aud: ['other'] }), { allowService: true }).ok).toBe(false);
    expect(verify(sign({ ...svc(), exp: NOW - 1 }), { allowService: true }).ok).toBe(false);
  });
});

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

describe('identify: which token, and the signing keys behind it', () => {
  const { identify, createKeySource } = require('../../src/web/access-auth');
  const TEAM_HOST = 'dabdemo.cloudflareaccess.com';
  const TTL = 60 * 60 * 1000;
  let clock;
  beforeEach(() => { clock = NOW * 1000; jest.spyOn(Date, 'now').mockImplementation(() => clock); });
  afterEach(() => jest.restoreAllMocks());

  /** A key source over a fake fetch: answers[i] is the i-th fetch's key list (the last repeats), or an Error. */
  function keySourceOver(answers) {
    const urls = [];
    const fetchJson = async (url) => {
      const a = answers[Math.min(urls.length, answers.length - 1)];
      urls.push(url);
      if (a instanceof Error) throw a;
      return { keys: a };
    };
    return { keySource: createKeySource(TEAM_HOST, { ttlMs: TTL, fetchJson }), urls };
  }
  const auth = (keySource, over = {}) => ({ keySource, aud: AUD, issuer: TEAM, ...over });
  const req = (headers) => ({ headers });

  test('the Cf-Access-Jwt-Assertion header beats the CF_Authorization cookie', async () => {
    const { keySource } = keySourceOver([KEYS]);
    const header = sign(good({ email: 'header@example.com' }));
    const cookie = `CF_Authorization=${sign(good({ email: 'cookie@example.com' }))}`;
    expect(await identify(req({ 'cf-access-jwt-assertion': header, cookie }), auth(keySource)))
      .toEqual({ ok: true, email: 'header@example.com' });
    // A bad header is not rescued by a good cookie: the header is the token.
    expect((await identify(req({ 'cf-access-jwt-assertion': 'x.y.z', cookie }), auth(keySource))).ok).toBe(false);
  });

  test('with no header, the CF_Authorization cookie is read from among other cookies', async () => {
    const { keySource } = keySourceOver([KEYS]);
    const cookie = `theme=dark; CF_Authorization=${sign(good())}; other=1`;
    expect(await identify(req({ cookie }), auth(keySource))).toEqual({ ok: true, email: 'you@example.com' });
  });

  test('no header and no cookie: refused, never thrown', async () => {
    const { keySource } = keySourceOver([KEYS]);
    expect(await identify(req({}), auth(keySource))).toMatchObject({ ok: false });
    expect(await identify(req({ cookie: 'NOT_CF_Authorization=abc' }), auth(keySource))).toMatchObject({ ok: false });
  });

  test('keys are fetched from the team\'s certs URL once and cached within the TTL', async () => {
    const { keySource, urls } = keySourceOver([KEYS]);
    const r = req({ 'cf-access-jwt-assertion': sign(good()) });
    expect((await identify(r, auth(keySource))).ok).toBe(true);
    expect((await identify(r, auth(keySource))).ok).toBe(true);
    expect(urls).toEqual([`https://${TEAM_HOST}/cdn-cgi/access/certs`]);
  });

  test('after the TTL the keys are fetched again', async () => {
    const { keySource, urls } = keySourceOver([KEYS]);
    const r = req({ 'cf-access-jwt-assertion': sign(good()) });
    await identify(r, auth(keySource));
    clock += TTL + 1;
    // the token is still valid at the new time
    const r2 = req({ 'cf-access-jwt-assertion': sign(good({ exp: Math.floor(clock / 1000) + 60 })) });
    expect((await identify(r2, auth(keySource))).ok).toBe(true);
    expect(urls).toHaveLength(2);
  });

  test('an unknown key id (rotation) forces exactly one refetch, which finds the new key', async () => {
    const rotated = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
    const jwk2 = { ...rotated.publicKey.export({ format: 'jwk' }), kid: 'k2', alg: 'RS256' };
    const { keySource, urls } = keySourceOver([KEYS, [jwk, jwk2]]);
    const r = req({ 'cf-access-jwt-assertion': sign(good(), { kid: 'k2', key: rotated.privateKey }) });
    expect(await identify(r, auth(keySource))).toEqual({ ok: true, email: 'you@example.com' });
    expect(urls).toHaveLength(2);
  });

  test('a key id that is still unknown after the refetch is refused after exactly one refetch', async () => {
    const { keySource, urls } = keySourceOver([KEYS]);
    const r = req({ 'cf-access-jwt-assertion': sign(good(), { kid: 'forged' }) });
    expect(await identify(r, auth(keySource))).toMatchObject({ ok: false, reason: 'unknown signing key' });
    expect(urls).toHaveLength(2);
  });

  test('a certs document without a keys array refuses everything', async () => {
    const fetchJson = async () => ({ nope: true });
    const keySource = createKeySource(TEAM_HOST, { fetchJson });
    expect(await identify(req({ 'cf-access-jwt-assertion': sign(good()) }), auth(keySource)))
      .toMatchObject({ ok: false, reason: 'unknown signing key' });
  });

  // identify itself rejects when the keys cannot be fetched; every caller
  // (server.js HTTP + upgrade handlers, mcp-http.js) turns that into a refusal.
  test('a failed key fetch rejects identify (no identity is ever granted)', async () => {
    const { keySource } = keySourceOver([new Error('certs answered HTTP 502')]);
    await expect(identify(req({ 'cf-access-jwt-assertion': sign(good()) }), auth(keySource)))
      .rejects.toThrow(/HTTP 502/);
  });

  test('a failed key fetch becomes a 403 refusal at the web server, not a crash', async () => {
    const http = require('http');
    const { createWebServer } = require('../../src/web/server');
    const { keySource } = keySourceOver([new Error('certs answered HTTP 502')]);
    const server = createWebServer({ identify: (r) => identify(r, auth(keySource)), onSocket: () => {} });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    try {
      const res = await new Promise((resolve, reject) => {
        http.get({ host: '127.0.0.1', port: server.address().port, path: '/', headers: { 'cf-access-jwt-assertion': sign(good()) } }, (m) => {
          let body = '';
          m.on('data', (c) => { body += c; });
          m.on('end', () => resolve({ status: m.statusCode, body }));
        }).on('error', reject);
      });
      expect(res.status).toBe(403);
      expect(res.body).toMatch(/HTTP 502/);
    } finally { await new Promise((r) => server.close(r)); }
  });

  test('a failed forced refetch does not poison the cache: known-key tokens keep working', async () => {
    const { keySource, urls } = keySourceOver([KEYS, new Error('down'), KEYS]);
    await expect(identify(req({ 'cf-access-jwt-assertion': sign(good(), { kid: 'forged' }) }), auth(keySource))).rejects.toThrow(/down/);
    expect(await identify(req({ 'cf-access-jwt-assertion': sign(good()) }), auth(keySource))).toEqual({ ok: true, email: 'you@example.com' });
    expect(urls).toHaveLength(2); // the cached keys served the second token
  });

  // Was a bug: every made-up kid forced a refetch (N tokens => 1 + N fetches of the certs URL).
  // A forced refetch is now allowed once per minRefetchMs (30 s by default).
  test('N tokens with N different forged kids cause a bounded number of key fetches', async () => {
    const { keySource, urls } = keySourceOver([KEYS]);
    const N = 20;
    for (let i = 0; i < N; i++) {
      const r = req({ 'cf-access-jwt-assertion': sign(good(), { kid: `forged-${i}` }) });
      expect((await identify(r, auth(keySource))).ok).toBe(false);
    }
    expect(urls.length).toBeLessThanOrEqual(2);
  });

  test('after the cool-down a further unknown kid may refetch once more; concurrent ones share one fetch', async () => {
    const { keySource, urls } = keySourceOver([KEYS]);
    const forged = (k) => req({ 'cf-access-jwt-assertion': sign(good(), { kid: k }) });
    await identify(forged('f1'), auth(keySource));
    expect(urls).toHaveLength(2); // the first fetch, then one forced refetch
    clock += 31 * 1000;
    await Promise.all(['f2', 'f3', 'f4'].map((k) => identify(forged(k), auth(keySource))));
    expect(urls).toHaveLength(3); // one more, shared by all three
  });
});
