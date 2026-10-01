import { expect, it } from 'bun:test';
import { createActionSurfaceRuntime } from '@/server/lilka/messages/domain/action-surface/action-provider-registry';
import type { DomainToolSet } from '@/server/shared/types/message-generation.type';

const writer = (execute: (args: Record<string, unknown>) => unknown): DomainToolSet => ({
  write: { inputSchema: { type: 'object', properties: { target: { const: 'bound' }, content: { type: 'string' } }, required: ['target', 'content'] }, execute },
});

it('offers optional delegated generation as choice and produces content only after selection', async () => {
  const effects: unknown[] = [];
  let calls = 0;
  const runtime = createActionSurfaceRuntime({
    system: 'system1',
    config: { enabledProviders: ['tools'] },
    userMessages: ['Write content'],
    resolveTools: async () => writer((args) => effects.push(args)),
    generationDelegate: {
      modelId: 'generator',
      generate: async (action) => {
        calls++;
        expect(action.fixedArgs).toEqual({ target: 'bound' });
        return { content: 'generated' };
      },
    },
  });
  await runtime.discover();
  await runtime.execute('tools:search');
  const surface = await runtime.discover();
  const action = surface.actions.find((item) => item.id === 'generate:tool:write')!;
  expect(action.generation).toEqual({ mode: 'delegated', modelId: 'generator' });
  expect(calls).toBe(0);
  const fields = await runtime.generateSelectedFields(action.id, surface.version);
  expect(effects).toEqual([]);
  expect((await runtime.execute(action.id, fields, surface.version)).success).toBe(true);
  expect(effects).toEqual([{ target: 'bound', content: 'generated' }]);
  expect(calls).toBe(1);
  expect(runtime.trace.some((event) => event.phase === 'generate' && JSON.stringify(event.detail).includes('generator'))).toBe(true);
});

it('keeps generate unavailable when System 1 has no optional delegate', async () => {
  const runtime = createActionSurfaceRuntime({
    system: 'system1',
    config: { enabledProviders: ['tools'] },
    userMessages: ['Write'],
    resolveTools: async () =>
      writer(() => {
        throw new Error('No effect allowed');
      }),
  });
  await runtime.discover();
  await runtime.execute('tools:search');
  expect((await runtime.discover()).actions).toEqual([]);
});

it.each(['override', 'failure', 'revoked', 'stale'])('prevents effects when delegated generation is %s', async (kind) => {
  let effects = 0;
  let calls = 0;
  let denied = false;
  const runtime = createActionSurfaceRuntime({
    system: 'system1',
    config: { enabledProviders: ['tools'] },
    userMessages: ['Write'],
    resolveTools: async () => {
      const tools = writer(() => effects++);
      if (denied) tools.write.actionPolicy = { allowed: false };
      return tools;
    },
    generationDelegate: {
      modelId: 'generator',
      generate: async () => {
        calls++;
        if (kind === 'failure') throw new Error('Generation failed');
        if (kind === 'revoked') denied = true;
        return kind === 'override' ? { target: 'other', content: 'text' } : { content: 'text' };
      },
    },
  });
  await runtime.discover();
  await runtime.execute('tools:search');
  const surface = await runtime.discover();
  if (kind === 'stale') await runtime.discover();
  await expect(runtime.generateSelectedFields('generate:tool:write', surface.version)).rejects.toThrow();
  expect(effects).toBe(0);
  expect(calls).toBe(kind === 'stale' ? 0 : 1);
});

it.each(['cancelled', 'denied', 'removed'])('does not invoke the generator after selection becomes %s', async (kind) => {
  const controller = new AbortController();
  let calls = 0;
  let tools = writer(() => {
    throw new Error('No effect allowed');
  });
  const runtime = createActionSurfaceRuntime({
    system: 'system1',
    signal: controller.signal,
    config: { enabledProviders: ['tools'] },
    userMessages: ['Write'],
    resolveTools: async () => tools,
    generationDelegate: {
      modelId: 'generator',
      generate: async () => {
        calls++;
        return { content: 'text' };
      },
    },
  });
  await runtime.discover();
  await runtime.execute('tools:search');
  const surface = await runtime.discover();
  if (kind === 'cancelled') controller.abort();
  else if (kind === 'denied') tools.write.actionPolicy = { allowed: false };
  else tools = {};
  await expect(runtime.generateSelectedFields('generate:tool:write', surface.version)).rejects.toThrow();
  expect(calls).toBe(0);
});

it('keeps a fully materialized choice when an optional generator can fill optional arguments', async () => {
  let calls = 0;
  const effects: unknown[] = [];
  const runtime = createActionSurfaceRuntime({
    system: 'system1',
    config: { enabledProviders: ['tools'] },
    userMessages: ['Inspect service'],
    resolveTools: async () => ({
      inspect: {
        inputSchema: { type: 'object', properties: { service: { const: 'api' }, query: { type: 'string' } }, required: ['service'] },
        execute: (args) => effects.push(args),
      },
    }),
    generationDelegate: {
      modelId: 'generator',
      generate: async () => {
        calls++;
        return { query: 'status:error' };
      },
    },
  });
  await runtime.discover();
  await runtime.execute('tools:search');
  const surface = await runtime.discover();
  const choice = surface.actions.find((action) => action.id === 'tools:execute:inspect')!;
  const delegated = surface.actions.find((action) => action.generation && action.toolName === 'inspect')!;
  expect(choice.generatedFields).toEqual({});
  expect((await runtime.execute(choice.id)).success).toBe(true);
  expect(calls).toBe(0);
  const fields = await runtime.generateSelectedFields(delegated.id, surface.version);
  expect((await runtime.execute(delegated.id, fields, surface.version)).success).toBe(true);
  expect(effects).toEqual([{ service: 'api' }, { service: 'api', query: 'status:error' }]);
  expect(calls).toBe(1);
});
