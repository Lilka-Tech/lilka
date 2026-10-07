import 'reflect-metadata';
import { expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { MemoryBackendKind, MemoryStoreScopeType } from '@/server/lilka/memories/domain/memory-runtime.types';
import { MemoryRuntimeTargetSchema } from '@/server/lilka/memories/inbound/dtos/memory.dto';
import { MemoryRouter } from '@/server/lilka/memories/inbound/routers/memory.router';

it('reads a native document that legitimately discusses an error without treating its content as failure', async () => {
  const calls: unknown[] = [];
  const accountId = randomUUID();
  const page = { path: 'memory.md', body: 'A memory may legitimately discuss an error' };
  const router = new MemoryRouter(
    {
      read: async (target: unknown, path: string) => {
        calls.push({ target, path });
        return page;
      },
    } as any,
    {} as any,
    {} as any,
    { execute: async () => ({ activeAccountId: accountId }) } as any,
    {} as any,
    { migrate: async () => ({ conflicts: 0 }) } as any,
  );
  expect(await router.readMemory({ scopeType: MemoryStoreScopeType.USER, path: 'memory.md' })).toBe(page);
  expect(calls).toEqual([{ target: { backend: MemoryBackendKind.OPERATIONAL, scope: { type: MemoryStoreScopeType.USER, id: accountId } }, path: 'memory.md' }]);
});

it('rejects the removed investigative backend at the public DTO boundary', () => {
  // The enum value remains readable for historical audit rows, while new API input is operational-only.
  expect(() => MemoryRuntimeTargetSchema.parse({ backend: MemoryBackendKind.INVESTIGATIVE, scopeType: MemoryStoreScopeType.USER })).toThrow();
});
