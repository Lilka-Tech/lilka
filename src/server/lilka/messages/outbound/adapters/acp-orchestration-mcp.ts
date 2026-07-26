import { createInterface } from 'node:readline';

type RpcMessage = { id?: number | string; method?: string; params?: Record<string, unknown> };

async function main(): Promise<void> {
  const endpoint = process.env.LILKA_ORCHESTRATION_URL;
  const token = process.env.LILKA_ORCHESTRATION_TOKEN;
  const canExitSubagency = process.env.LILKA_ORCHESTRATION_CAN_EXIT_SUBAGENCY === 'true';
  if (!endpoint || !token) throw new Error('Lilka orchestration MCP requires its session endpoint and token');

  const tools = [
    {
      name: 'send_task',
      description: 'Route the current agency task to an authorized next step. Lilka validates the target and owns the route.',
      inputSchema: {
        type: 'object',
        properties: {
          instruction: { type: 'string' },
          targetStepId: { type: 'string' },
          label: { type: 'string', enum: ['cancelado', 'concluído', 'falha'] },
        },
        required: ['instruction'],
      },
    },
    ...(canExitSubagency
      ? [
          {
            name: 'complete_subagency',
            description: 'Complete the current sub-agency and return its output to its parent agency.',
            inputSchema: {
              type: 'object',
              properties: { output: { type: 'string' }, targetStepId: { type: 'string' } },
              required: ['output'],
            },
          },
        ]
      : []),
  ];

  const write = (message: unknown) => process.stdout.write(`${JSON.stringify(message)}\n`);
  const rpcError = (id: RpcMessage['id'], message: string) => write({ jsonrpc: '2.0', id, error: { code: -32602, message } });

  for await (const line of createInterface({ input: process.stdin, crlfDelay: Infinity })) {
    let message: RpcMessage;
    try {
      message = JSON.parse(line) as RpcMessage;
    } catch {
      continue;
    }
    if (message.method === 'initialize') {
      write({
        jsonrpc: '2.0',
        id: message.id,
        result: { protocolVersion: '2025-03-26', capabilities: { tools: {} }, serverInfo: { name: 'lilka-orchestration', version: '1.0.0' } },
      });
      continue;
    }
    if (message.method === 'tools/list') {
      write({ jsonrpc: '2.0', id: message.id, result: { tools } });
      continue;
    }
    if (message.method === 'tools/call') {
      const name = message.params?.name;
      const args = message.params?.arguments;
      if ((name !== 'send_task' && name !== 'complete_subagency') || !args || typeof args !== 'object') {
        rpcError(message.id, 'Unknown orchestration tool');
        continue;
      }
      try {
        const response = await fetch(`${endpoint}/intent`, {
          method: 'POST',
          headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
          body: JSON.stringify({ toolName: name, input: args }),
        });
        if (!response.ok) throw new Error((await response.json().catch(() => ({ error: 'Bridge rejected intent' }))).error);
        write({ jsonrpc: '2.0', id: message.id, result: { content: [{ type: 'text', text: 'Intent accepted by Lilka orchestration.' }] } });
      } catch (error) {
        rpcError(message.id, error instanceof Error ? error.message : String(error));
      }
      continue;
    }
    if (message.id !== undefined) write({ jsonrpc: '2.0', id: message.id, error: { code: -32601, message: 'Method not found' } });
  }
}

void main().catch((error) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
});
