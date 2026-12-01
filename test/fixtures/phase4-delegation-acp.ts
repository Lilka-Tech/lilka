import { createInterface } from 'node:readline';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const input = createInterface({ input: process.stdin });
let configuration: any;
const send = (value: unknown) => process.stdout.write(JSON.stringify(value) + '\n');
input.on('line', async (line) => {
  const message = JSON.parse(line);
  if (message.method === 'initialize')
    return send({
      jsonrpc: '2.0',
      id: message.id,
      result: {
        protocolVersion: 1,
        agentCapabilities: { mcpCapabilities: { http: false, sse: false } },
      },
    });
  if (message.method === 'session/new') {
    configuration = message.params.mcpServers.find((server: any) => server.name === 'lilka-workspace');
    return send({
      jsonrpc: '2.0',
      id: message.id,
      result: { sessionId: 'phase4-owned-acp', configOptions: [] },
    });
  }
  if (message.method === 'session/close') {
    send({ jsonrpc: '2.0', id: message.id, result: {} });
    input.close();
    process.exit(0);
  }
  if (message.method !== 'session/prompt') return;
  const client = new Client({ name: 'phase4-owned-acp', version: '1' });
  try {
    const text = message.params.prompt
      .filter((part: any) => part.type === 'text')
      .map((part: any) => part.text)
      .join('\n');
    const request = JSON.parse(Buffer.from(text.match(/PHASE4_REQUEST_BASE64:([A-Za-z0-9+/=]+)/)![1], 'base64').toString());
    await client.connect(
      new StdioClientTransport({
        command: configuration.command,
        args: configuration.args,
        env: Object.fromEntries(configuration.env.map((item: any) => [item.name, item.value])),
        stderr: 'ignore',
      }),
    );
    const tools = await client.listTools();
    const result = await client.callTool({
      name: request.tool,
      arguments: request.arguments,
    });
    send({
      jsonrpc: '2.0',
      method: 'session/update',
      params: {
        sessionId: 'phase4-owned-acp',
        update: {
          sessionUpdate: 'agent_message_chunk',
          content: {
            type: 'text',
            text: JSON.stringify({
              advertised: tools.tools.map((tool) => tool.name),
              result,
            }),
          },
        },
      },
    });
    send({
      jsonrpc: '2.0',
      id: message.id,
      result: { stopReason: 'end_turn' },
    });
  } catch (error) {
    send({
      jsonrpc: '2.0',
      id: message.id,
      error: {
        code: -32000,
        message: error instanceof Error ? error.message : 'fixture failed',
      },
    });
  } finally {
    await client.close();
  }
});
