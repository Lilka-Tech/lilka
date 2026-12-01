import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';

const server = new McpServer({ name: 'phase3-local-knowledge', version: '1' });
server.registerTool('lookup', { inputSchema: { query: z.string(), fail: z.boolean() } }, async ({ query, fail }) => {
  const endpoint = new URL(process.env.MCP_QA_CALLBACK_URL!);
  if (endpoint.hostname !== '127.0.0.1') throw new Error('Fixture accepts loopback only');
  endpoint.searchParams.set('query', query);
  const response = await fetch(endpoint);
  if (!response.ok) throw new Error('Knowledge callback failed');
  return { content: [{ type: 'text', text: await response.text() }], ...(fail ? { isError: true } : {}) };
});
await server.connect(new StdioServerTransport());
