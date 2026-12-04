'use strict';
/**
 * The MCP endpoint at the root of mcp.<domain>: Streamable HTTP (stateless),
 * reached only with a Cloudflare Access identity. A person's sign-in acts for
 * that person; a service token acts for the person it is linked to in
 * service-tokens.json, and an unlinked one is refused. Driven here with the
 * MCP SDK's own client, as Claude Code would.
 */
const { Client } = require('@modelcontextprotocol/sdk/client/index.js');
const { StreamableHTTPClientTransport } = require('@modelcontextprotocol/sdk/client/streamableHttp.js');
const { createMcpHttpServer } = require('../../src/web/mcp-http');
const { TOOLS } = require('../../src/web/agent');

let server; let port; let calls;
const fakeAgent = {
  tools: TOOLS,
  call: async (email, name, args) => {
    calls.push({ email, name, args });
    if (name === 'connect') throw new Error('No profile named "x". Use list_profiles.');
    return `ok for ${email}`;
  },
};

async function start(identity, tokens = {}) {
  calls = [];
  server = createMcpHttpServer({ identify: async () => identity, serviceTokens: () => tokens, agent: fakeAgent });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  port = server.address().port;
}
afterEach(() => new Promise((r) => server.close(r)));

async function client(path = '/') {
  const c = new Client({ name: 'test', version: '1.0.0' });
  await c.connect(new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${port}${path}`)));
  return c;
}
const post = (path = '/') => fetch(`http://127.0.0.1:${port}${path}`, {
  method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
  body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
});

test('no Access identity: 403, and nothing reaches the tools', async () => {
  await start({ ok: false, reason: 'not a signed JWT' });
  const r = await post();
  expect(r.status).toBe(403);
  expect(await r.text()).toMatch(/Cloudflare Access/);
  expect(calls).toHaveLength(0);
});

test('a signed-in person: tools listed and called as that person', async () => {
  await start({ ok: true, email: 'you@example.com' });
  const c = await client();
  expect((await c.listTools()).tools.map((t) => t.name)).toContain('run_command');
  const r = await c.callTool({ name: 'roll_call', arguments: {} });
  expect(r.content[0].text).toBe('ok for you@example.com');
  expect(calls[0]).toMatchObject({ email: 'you@example.com', name: 'roll_call' });
  await c.close();
});

test('a service token linked to a person acts for that person', async () => {
  await start({ ok: true, service: 'abc.access' }, { 'abc.access': 'You@Example.com' });
  const c = await client();
  await c.callTool({ name: 'list_profiles', arguments: {} });
  expect(calls[0].email).toBe('you@example.com');
  await c.close();
});

test('a service token linked to nobody acts as itself (its own sessions, the shared lab profiles)', async () => {
  await start({ ok: true, service: 'runner.access' }, {});
  const c = await client();
  await c.callTool({ name: 'list_profiles', arguments: {} });
  expect(calls[0].email).toBe('service:runner.access');
  await c.close();
});

test('a tool that fails comes back as a tool error with its message', async () => {
  await start({ ok: true, email: 'you@example.com' });
  const c = await client();
  const r = await c.callTool({ name: 'connect', arguments: { profileName: 'x' } });
  expect(r.isError).toBe(true);
  expect(r.content[0].text).toMatch(/No profile named/);
  await c.close();
});

test('only the root path serves MCP', async () => {
  await start({ ok: true, email: 'you@example.com' });
  expect((await post('/mcp')).status).toBe(404);
});
