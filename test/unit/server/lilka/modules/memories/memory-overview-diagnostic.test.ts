import 'reflect-metadata';
import { expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { MemoryBackendKind, MemoryStoreScopeType } from '@/server/lilka/memories/domain/memory-runtime.types';
import { MemoryRuntimeTargetSchema } from '@/server/lilka/memories/inbound/dtos/memory.dto';
import { MemoryRouter } from '@/server/lilka/memories/inbound/routers/memory.router';

it('reads the ai-memory briefing without interpreting document content as a transport error', async () => {
  const calls: unknown[] = [];
  const router = new MemoryRouter(
    {} as any,
    { execute: async () => ({ activeAccountId: randomUUID() }) } as any,
    {} as any,
    {
      callTool: async (input: unknown) => {
        calls.push(input);
        return { error: 'A memory page may legitimately discuss an error' };
      },
    } as any,
    {} as any,
  );
  const target = { backend: MemoryBackendKind.OPERATIONAL, scopeType: MemoryStoreScopeType.USER } as const;
  const overview = await router.queryRuntimeOverview(target);
  expect(overview).toMatchObject({ backend: 'operational', operation: 'memory_briefing' });
  expect(overview.content).toContain('legitimately');
  expect(calls).toHaveLength(1);
  expect(calls[0]).toMatchObject({ backend: 'operational', access: ['read'], name: 'memory_briefing' });
});

it('rejects the removed investigative backend at the public DTO boundary', () => {
  // The enum value remains readable for historical audit rows, while new API input is operational-only.
  expect(() => MemoryRuntimeTargetSchema.parse({ backend: MemoryBackendKind.INVESTIGATIVE, scopeType: MemoryStoreScopeType.USER })).toThrow();
});
