/** Dedicated localhost MCP Streamable HTTP fixture with real SSE responses. */

import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:https';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';

const directory = mkdtempSync(join(tmpdir(), 'lilka-mcp-ca-'));
const certPath = join(directory, 'cert.pem');
execFileSync(
  'openssl',
  [
    'req',
    '-x509',
    '-newkey',
    'rsa:2048',
    '-nodes',
    '-keyout',
    join(directory, 'key.pem'),
    '-out',
    certPath,
    '-days',
    '1',
    '-subj',
    '/CN=localhost',
    '-addext',
    'subjectAltName=IP:127.0.0.1,DNS:localhost',
  ],
  { stdio: 'ignore' },
);
const sessions = new Map();
const server = createServer({ key: readFileSync(join(directory, 'key.pem')), cert: readFileSync(certPath) }, async (request, response) => {
  if (request.url !== '/mcp') {
    response.writeHead(404).end();
    return;
  }
  let transport = sessions.get(request.headers['mcp-session-id']);
  if (!transport) {
    if (request.method !== 'POST') {
      response.writeHead(400).end();
      return;
    }
    const protocol = new Server({ name: 'qa-phase3-local-http', version: '1.0.0' }, { capabilities: { tools: {} } });
    protocol.setRequestHandler(ListToolsRequestSchema, async () => ({
      tools: [
        {
          name: 'qa_echo',
          description: 'Local synthetic echo, no external resources',
          inputSchema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] },
          annotations: { readOnlyHint: true },
          _meta: { 'lilka/generative': false },
        },
      ],
    }));
    protocol.setRequestHandler(CallToolRequestSchema, async ({ params }) => ({ content: [{ type: 'text', text: `QA_HTTP_ECHO:${params.arguments?.text}` }] }));
    transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: randomUUID,
      enableJsonResponse: false,
      onsessioninitialized: (id) => sessions.set(id, transport),
    });
    await protocol.connect(transport);
  }
  try {
    await transport.handleRequest(request, response);
  } catch {
    if (!response.headersSent) response.writeHead(500).end();
  }
});
server.listen(0, '127.0.0.1', () =>
  console.log(
    JSON.stringify({ certPath, origin: `https://127.0.0.1:${server.address().port}/mcp`, transport: 'streamable-http', responseMode: 'native SDK SSE' }),
  ),
);
process.on('SIGTERM', () => {
  for (const transport of sessions.values()) void transport.close();
  server.close(() => {
    rmSync(directory, { recursive: true, force: true });
    process.exit(0);
  });
});
