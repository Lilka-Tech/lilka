import { expect, it } from 'bun:test';
import { SystemOneChatAdapter } from '@/server/lilka/messages/outbound/adapters/system-one-chat.adapter';
import { MemoryTools } from '@/server/lilka/tools/outbound/tools/lilka/memory.tools';

it('keeps request A principal when System One starts with refreshed settings B and refuses the USER effect', async () => {
  const definitions = new Map<string, any>();
  let writes = 0;
  new MemoryTools(
    { register: (name: string, definition: any) => definitions.set(name, definition) } as any,
    {} as any,
    { execute: async () => ({ activeAccountId: 'account-B' }) } as any,
    {} as any,
    {} as any,
    { findOne: async () => null } as any,
    undefined,
    undefined,
    undefined,
    { write: async () => writes++ } as any,
    { migrate: async () => ({ conflicts: 0 }) } as any,
  ).registerAll();
  let captured: string | undefined;
  const adapter = new SystemOneChatAdapter(
    { resolve: async () => ({ toolPermissions: [], skills: [] }) } as any,
    {
      buildToolSet: async (_permissions: any, options: any) => {
        captured = options.memoryPrincipal;
        await expect(
          definitions
            .get('memory_write')
            .execute({ scopeType: 'user', path: 'memory.md', body: 'A private', expectedRevision: 0, __activeMemoryPrincipal: options.memoryPrincipal }),
        ).rejects.toThrow('principal');
        throw new Error('captured-principal-tested');
      },
    } as any,
    {} as any,
    {} as any,
  );
  const stream = adapter.run({
    memoryPrincipal: 'account-A',
    userSettings: { activeAccountId: 'account-B' },
    agent: { id: 'agent', defaultResponses: [] },
    model: { id: 'model', name: 'model', provider: {} },
    userPrompt: 'hello',
    conversationId: 'conversation',
    generationRunId: 'run',
  } as any);
  try {
    while (!(await stream.next()).done) {}
  } catch {
    /* Tool build deliberately stops before any provider call. */
  }
  expect(captured).toBe('account-A');
  expect(writes).toBe(0);
});
