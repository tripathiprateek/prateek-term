'use strict';
/**
 * The MCP endpoint at the root of mcp.<domain> (Streamable HTTP, stateless: one
 * MCP server and transport per request; terminal sessions live in agent.js, not
 * in the MCP session). Behind Cloudflare Access, like the web client, but
 * agents may use a service token: Access signs a JWT without an email. The
 * token acts as itself ("service:<client id>"), or as a person when its Client
 * ID is linked in DATA_DIR/service-tokens.json
 * ({"<client id>.access": "person@example.com"}, read on every request).
 */

const http = require('http');
const { Server } = require('@modelcontextprotocol/sdk/server/index.js');
const { StreamableHTTPServerTransport } = require('@modelcontextprotocol/sdk/server/streamableHttp.js');
const { ListToolsRequestSchema, CallToolRequestSchema } = require('@modelcontextprotocol/sdk/types.js');

const VERSION = '0.2.0';

function refuse(res, status, message) {
  res.writeHead(status, { 'content-type': 'text/plain; charset=utf-8' }).end(message);
}

/** The MCP server for one request, acting for one person. */
function mcpServerFor(email, agent) {
  const server = new Server({ name: 'prateek-term-web', version: VERSION }, { capabilities: { tools: {} } });
  server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: agent.tools }));
  server.setRequestHandler(CallToolRequestSchema, async (req) => {
    try {
      const text = await agent.call(email, req.params.name, req.params.arguments || {});
      return { content: [{ type: 'text', text }] };
    } catch (e) {
      return { content: [{ type: 'text', text: `Error: ${e.message}` }], isError: true };
    }
  });
  return server;
}

/**
 * @param {{identify: (req) => Promise<{ok, email?, service?, reason?}>,
 *          serviceTokens: () => Record<string, string>, agent, log?: Function}} deps
 */
function createMcpHttpServer({ identify, serviceTokens, agent, log = () => {} }) {
  return http.createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    const who = await identify(req).catch((e) => ({ ok: false, reason: e.message }));
    if (!who.ok) { refuse(res, 403, `Not signed in through Cloudflare Access (${who.reason}).`); return; }
    // A service token acts for the person it is linked to, or as itself: the
    // profiles are the shared lab list either way; sessions and settings follow
    // the identity.
    let email = who.email;
    if (!email) {
      const linked = (serviceTokens() || {})[who.service];
      email = linked ? String(linked).toLowerCase() : `service:${who.service}`;
    }
    if (String(req.url).split('?')[0] !== '/') { refuse(res, 404, 'The MCP endpoint is at the root path (/).'); return; }

    const server = mcpServerFor(email, agent);
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    res.on('close', () => { transport.close().catch(() => {}); server.close().catch(() => {}); });
    try {
      await server.connect(transport);
      await transport.handleRequest(req, res);
    } catch (e) {
      log(`[mcp] request failed for ${email}: ${e.message}`);
      if (!res.headersSent) refuse(res, 500, 'MCP request failed.');
    }
  });
}

module.exports = { createMcpHttpServer };
