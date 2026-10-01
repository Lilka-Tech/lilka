import { expect, it } from 'bun:test';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { AcpWorkspaceBridge } from '@/server/lilka/messages/outbound/adapters/acp-workspace-bridge';

type Rpc = {
  id?: number;
  method?: string;
  result?: { tools?: Array<{ name: string; inputSchema: { properties: Record<string, unknown> } }>; content?: Array<{ text: string }>; capabilities?: unknown };
  error?: { message: string };
};
it('real MCP stdio refreshes contextual choices then accepts only declared generated fields after selection', async () => {
  const effects: Record<string, unknown>[] = [];
  const definition = {
    name: 'publish_note',
    group: 'workspace',
    description: 'Publish a note for payments',
    parametersSchema: { type: 'object', properties: { service: { const: 'payments' }, content: { type: 'string' } }, required: ['service', 'content'] },
  };
  const bridge = new AcpWorkspaceBridge(
    ['publish_note'],
    {
      getSchema: () => definition,
      execute: async (_: string, args: Record<string, unknown>) => {
        effects.push(args);
        return 'saved';
      },
    } as never,
    { get: () => definition } as never,
    {},
  );
  const config = await bridge.open();
  const child = spawn(config.command, config.args, {
    env: { ...process.env, ...Object.fromEntries(config.env.map((item) => [item.name, item.value])) },
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  const pending = new Map<number, (message: Rpc) => void>();
  const notifications: string[] = [];
  const reader = createInterface({ input: child.stdout });
  reader.on('line', (line) => {
    const message = JSON.parse(line) as Rpc;
    if (message.id !== undefined) pending.get(message.id)?.(message);
    else if (message.method) notifications.push(message.method);
  });
  let nextId = 0;
  const rpc = async (method: string, params: unknown = {}) => {
    const id = ++nextId;
    const result = new Promise<Rpc>((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error(`MCP timeout ${method}`)), 5000);
      pending.set(id, (message) => {
        clearTimeout(timeout);
        pending.delete(id);
        resolve(message);
      });
    });
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
    return result;
  };
  try {
    expect((await rpc('initialize')).result?.capabilities).toEqual({ tools: { listChanged: true } });
    expect((await rpc('tools/list')).result?.tools?.map((tool) => tool.name)).toEqual(['choice']);
    await rpc('tools/call', { name: 'choice', arguments: { choice: 'tools:search' } });
    const discovered = (await rpc('tools/list')).result?.tools ?? [];
    expect(JSON.stringify(discovered)).toContain('tools:execute:publish_note');
    expect((await rpc('tools/call', { name: 'publish_note', arguments: { service: 'secret', content: 'bad' } })).error).toBeDefined();
    await rpc('tools/call', { name: 'choice', arguments: { choice: 'tools:execute:publish_note' } });
    const generation = (await rpc('tools/list')).result?.tools ?? [];
    expect(generation.map((tool) => tool.name)).toEqual(['provide_generated_fields']);
    expect(generation[0]?.inputSchema.properties).toEqual({ content: { type: 'string' } });
    expect(effects).toEqual([]);
    const saved = await rpc('tools/call', { name: 'provide_generated_fields', arguments: { content: 'real stdio content' } });
    expect(saved.error).toBeUndefined();
    expect(effects).toHaveLength(1);
    expect(effects[0]).toMatchObject({ service: 'payments', content: 'real stdio content' });
    expect(notifications.filter((method) => method === 'notifications/tools/list_changed').length).toBeGreaterThanOrEqual(3);
  } finally {
    reader.close();
    child.kill();
    await bridge.close();
  }
}, 15000);
