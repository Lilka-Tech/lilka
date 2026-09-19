import 'reflect-metadata';
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AcpProviderEntity } from '@/server/lilka/acps/domain/entities/acp-provider.entity';
import { CreateAgentUseCase } from '@/server/lilka/agents/domain/use-cases/create-agent.use-case';
import { QueryAgentByIdUseCase } from '@/server/lilka/agents/domain/use-cases/query-agent-by-id.use-case';
import { createCognitivePreset } from '@/server/lilka/cognitive-runtime/domain/services/cognitive-policy';
import { MessageEntity } from '@/server/lilka/messages/domain/entities/message.entity';
import { GenerateConversationStreamUseCase } from '@/server/lilka/messages/domain/use-cases/generate-conversation-stream.use-case';
import { ExecutionStrategy } from '@/server/shared/enums/cognitive-runtime/execution-strategy.enum';
import { MessageRole } from '@/server/shared/enums/conversations/message-role.enum';
import { CognitivePolicySchema } from '@/server/shared/types/cognitive-policy';
import type { MessageStreamChunk } from '@/server/shared/types/message-generation.type';
import { createPersistedRuntimeHarness } from '../../../../fixtures/cognitive-runtime/persisted-runtime-harness';
import { REAL_ACP_ENGINES, requireRealAcpEngine } from '../../../../fixtures/cognitive-runtime/real-engine-harness';

// This opt-in exercises the persisted Agent/conversation execution boundary with real
// authenticated local ACPs. The existing HTTP fixture is boot infrastructure only:
// the test asserts that neither its decision nor generative adapter is invoked.
const enabled = process.env.LILKA_COGNITIVE_REAL_ENGINES === '1';
describe.skipIf(!enabled)('CRU-01/02/03/29 actual persisted Agents', () => {
  let harness: Awaited<ReturnType<typeof createPersistedRuntimeHarness>>;
  beforeAll(async () => {
    harness = await createPersistedRuntimeHarness();
  }, 30_000);
  afterAll(async () => {
    await harness?.close();
  });
  for (const [engine, mode] of REAL_ACP_ENGINES.flatMap((engine) => (['legacy', 'preset', 'custom'] as const).map((mode) => [engine, mode] as const))) {
    test(`${engine} executes a reloaded ${mode} Agent and persists its actual streamed response`, async () => {
      const { version } = requireRealAcpEngine(engine);
      const workspace = await mkdtemp(join(tmpdir(), `lilka-real-agent-${engine}-`));
      const controller = new AbortController();
      const deadline = setTimeout(() => controller.abort(new Error('Real Agent exceeded 60 seconds')), 60_000);
      const startedAt = Date.now();
      try {
        const provider = await harness.db
          .getRepository(AcpProviderEntity)
          .save({ name: `Real ${engine} validation`, command: engine === 'cursor' ? 'cursor-agent' : 'kiro-cli', args: ['acp'] });
        const cognitivePolicy =
          mode === 'legacy'
            ? undefined
            : mode === 'preset'
              ? createCognitivePreset(ExecutionStrategy.SYSTEM_2_ONLY, { generationEngines: [{ kind: 'acp', id: provider.id }] })
              : CognitivePolicySchema.parse({
                  version: 1,
                  controller: 'generative',
                  memory: { retrieval: false, writeMode: 'disabled' },
                  knowledge: { retrieval: false },
                  routes: {
                    loop: { engines: [{ kind: 'acp', id: provider.id }], fallbackOn: [], timeoutMs: 60000 },
                  },
                });
        const created = await harness.app.get(CreateAgentUseCase).execute({
          name: `Real ${engine} ${mode} ${randomUUID()}`,
          systemPrompt: 'Return the requested synthetic token directly. Do not call tools, inspect files, execute commands, or create files.',
          executionSequence: [{ type: 'acp', id: provider.id }],
          executionStrategy: ExecutionStrategy.SYSTEM_2_ONLY,
          ...(cognitivePolicy ? { cognitivePolicy } : {}),
        });
        const reloaded = await harness.app.get(QueryAgentByIdUseCase).execute(created.id);
        expect(reloaded.cognitivePolicy ?? null).toEqual(cognitivePolicy ?? null);
        expect(reloaded.resolvedExecutionSequence?.[0]?.id).toBe(provider.id);
        if (mode === 'custom') {
          expect(reloaded.cognitivePolicy?.routes.generation).toBeUndefined();
          expect(reloaded.cognitivePolicy?.routes.loop).toMatchObject({ fallbackOn: [], timeoutMs: 60000 });
          expect(reloaded.cognitivePolicy?.memory).toMatchObject({ retrieval: false, writeMode: 'disabled' });
          expect(reloaded.cognitivePolicy?.knowledge.retrieval).toBe(false);
        }
        const marker = `LILKA_PERSISTED_${randomUUID().replaceAll('-', '')}`;
        const events: MessageStreamChunk[] = [];
        const stream = harness.app.get(GenerateConversationStreamUseCase).execute({
          agentId: created.id,
          userPrompt: `Reply with exactly this token, without formatting: ${marker}`,
          context: { currentPath: workspace },
          abortSignal: controller.signal,
        });
        for await (const event of stream) events.push(event);
        const start = events.find((event) => event.type === 'conversation-created');
        if (!start || start.type !== 'conversation-created') throw new Error('Conversation creation event missing');
        const messages = await harness.db.getRepository(MessageEntity).find({ where: { conversationId: start.conversationId } });
        const assistant = messages.find((message) => message.role === MessageRole.ASSISTANT);
        expect(assistant?.lifecycleStatus).toBe('completed');
        expect(String(assistant?.content).trim()).toBe(marker);
        expect(
          events
            .filter((event) => event.type === 'text-delta')
            .map((event) => (event.type === 'text-delta' ? event.text : ''))
            .join('')
            .trim(),
        ).toBe(marker);
        expect(events.some((event) => event.type === 'finish')).toBe(true);
        expect(events.some((event) => event.type === 'tool-call')).toBe(false);
        expect(harness.stub.modelRequests).toHaveLength(0);
        expect(harness.stub.requests).toHaveLength(0);
        expect(await readdir(workspace)).toEqual([]);
        console.info(
          JSON.stringify({
            engine,
            mode,
            version,
            status: 'PASS',
            boundary: 'persisted-Agent-to-conversation-usecase-to-ACP-to-events-and-SQLite',
            elapsedMs: Date.now() - startedAt,
          }),
        );
      } finally {
        clearTimeout(deadline);
        controller.abort();
        await rm(workspace, { recursive: true, force: true });
      }
    }, 100_000);
  }
});
