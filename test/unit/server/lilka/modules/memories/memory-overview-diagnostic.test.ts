import 'reflect-metadata';
import { expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { initTRPC } from '@trpc/server';
import { fetchRequestHandler } from '@trpc/server/adapters/fetch';
import { MemoryBackendKind, MemoryStoreScopeType } from '@/server/lilka/memories/domain/memory-runtime.types';
import { MemoryRouter } from '@/server/lilka/memories/inbound/routers/memory.router';

it('separates investigative database errors from connected transport and preserves operational content', async () => {
  let result: unknown = [{ type: 'text', text: JSON.stringify({ error: 'Chroma database missing', details: '/private/fixture/path' }) }];
  const router = new MemoryRouter(
    {} as any,
    { execute: async () => ({ activeAccountId: randomUUID() }) } as any,
    {} as any,
    { initializationState: async () => null, callTool: async () => result } as any,
    {} as any,
  );
  const target = { backend: MemoryBackendKind.INVESTIGATIVE, scopeType: MemoryStoreScopeType.USER };
  await expect(router.queryRuntimeOverview(target)).rejects.toThrow('banco de memória ainda não existe');
  const trpc = initTRPC.create();
  const transport = trpc.router({ overview: trpc.procedure.query(() => router.queryRuntimeOverview(target)) });
  const response = await fetchRequestHandler({
    endpoint: '/trpc',
    req: new Request('http://localhost/trpc/overview'),
    router: transport,
    createContext: async () => ({}),
  });
  expect(response.status).toBe(400);
  const body = await response.text();
  expect(body).toContain('banco de memória ainda não existe');
  expect(body).not.toContain('/private/fixture/path');
  result = { error: 'internal diagnostic /private/fixture/path' };
  await expect(router.queryRuntimeOverview(target)).rejects.toThrow('diagnóstico de falha');
  result = { total_drawers: 0 };
  expect((await router.queryRuntimeOverview(target)).content).toContain('total_drawers');
  result = { error: 'A document may legitimately discuss an error' };
  expect((await router.queryRuntimeOverview({ ...target, backend: MemoryBackendKind.OPERATIONAL })).content).toContain('legitimately');
});

it('reports only server-observed new stores without querying or initializing the provider', async () => {
  let calls = 0;
  let state: string | null = 'new';
  const router = new MemoryRouter(
    {} as any,
    { execute: async () => ({ activeAccountId: randomUUID() }) } as any,
    {} as any,
    {
      initializationState: async () => state,
      callTool: async () => {
        calls++;
        throw new Error('provider failure');
      },
    } as any,
    {} as any,
  );
  const target = { backend: MemoryBackendKind.INVESTIGATIVE, scopeType: MemoryStoreScopeType.USER };
  expect(await router.queryRuntimeOverview(target)).toEqual({
    backend: 'investigative',
    operation: 'mempalace_status',
    content: '',
    initialization: { source: 'lilka', state: 'new' },
  });
  expect(calls).toBe(0);
  for (const unresolved of [null, 'unverified', 'write-started', 'ready', 'missing']) {
    state = unresolved;
    await expect(router.queryRuntimeOverview(target)).rejects.toThrow('provider failure');
  }
  expect(calls).toBe(5);
});
