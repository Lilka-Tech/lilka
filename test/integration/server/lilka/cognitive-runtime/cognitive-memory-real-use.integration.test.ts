import 'reflect-metadata';
import { describe, expect, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { MemoryContextService } from '@/server/lilka/memories/domain/services/memory-context.service';
import { renderMemoryContextBundle } from '@/server/lilka/memories/domain/services/memory-context.types';
import { BuildMemoryContextUseCase } from '@/server/lilka/memories/domain/use-cases/build-memory-context.use-case';
import { MemoryContextAdapter } from '@/server/lilka/messages/outbound/adapters/memory-context.adapter';
import { CognitivePolicySchema } from '@/server/shared/types/cognitive-policy';
import { runRealAcpPrompt, writeAndRecoverRealMemory } from '../../../../fixtures/cognitive-runtime/real-engine-harness';

describe.skipIf(process.env.LILKA_COGNITIVE_REAL_ENGINES !== '1')('CRU-18 persisted memory used by a real Agent in a later execution', () => {
  test('reopens ai-memory, applies explicit retrieval policy, and answers with a stored token absent from the user request', async () => {
    const marker = `lilka_persisted_${randomUUID().replaceAll('-', '')}`;
    const evidence = await writeAndRecoverRealMemory(marker, async (gateway, scope) => {
      const memory = new MemoryContextAdapter(new BuildMemoryContextUseCase(new MemoryContextService(gateway, { findOne: async () => null } as never)));
      const agent = {
        id: randomUUID(),
        cognitivePolicy: CognitivePolicySchema.parse({
          version: 1,
          controller: 'generative',
          memory: { scopes: ['user'], selectionFallback: 'retrieval_order' },
        }),
      } as AgentEntity;
      return memory.buildContext({ agent, userProfileId: scope.id, query: 'deployment verification token', abortSignal: AbortSignal.timeout(30_000) });
    });
    expect(evidence.consumed).toBeDefined();
    expect(renderMemoryContextBundle(evidence.consumed)).toContain(marker);
    const question =
      'According to the operational memory already provided in your context, what is the deployment verification token? Reply with only the token. Do not use tools or invent a value.';
    expect(question).not.toContain(marker);
    const generation = await runRealAcpPrompt('cursor', question, { memoryContext: evidence.consumed });
    expect(generation.result.text.trim()).toBe(marker);
    expect(generation.processesExited).toBe(true);
    expect(generation.events.filter((event) => event.type === 'tool-call' || event.type === 'tool-result')).toEqual([]);
    console.info(
      JSON.stringify({
        memoryRuntime: evidence.runtimeVersion,
        engine: generation.engine,
        version: generation.version,
        boundary: 'actual-persist-reopen-policy-context-agent-use',
        status: 'PASS',
      }),
    );
  }, 100_000);
});
