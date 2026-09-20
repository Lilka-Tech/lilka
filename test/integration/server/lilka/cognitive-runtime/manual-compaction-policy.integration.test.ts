import { expect, test } from 'bun:test';
import { CognitivePolicySchema } from '@/server/lilka/cognitive-runtime/domain/types/cognitive-policy.types';
import { ConversationEntity } from '@/server/lilka/conversations/domain/entities/conversation.entity';
import { ContextCheckpointService } from '@/server/lilka/execution-traces/application/services/context-checkpoint.service';
import { ContextCheckpointEntity } from '@/server/lilka/execution-traces/domain/entities/context-checkpoint.entity';
import { ContextCheckpointPointerEntity } from '@/server/lilka/execution-traces/domain/entities/context-checkpoint-pointer.entity';
import { TraceRedactionService } from '@/server/lilka/execution-traces/domain/services/trace-redaction.service';
import { MessageEntity } from '@/server/lilka/messages/domain/entities/message.entity';
import { ConversationCompactionService } from '@/server/lilka/messages/domain/services/conversation-compaction.service';
import { ConversationHistoryWindowService } from '@/server/lilka/messages/domain/services/conversation-history-window.service';
import { PrepareConversationContextUseCase } from '@/server/lilka/messages/domain/use-cases/prepare-conversation-context.use-case';
import { MessageRouter } from '@/server/lilka/messages/inbound/routers/message.router';
import { MessagesRepositoryAdapter } from '@/server/lilka/messages/outbound/adapters/messages.repository.adapter';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import { ConversationKind } from '@/server/shared/enums/conversations/conversation-kind.enum';
import { MessageRole } from '@/server/shared/enums/conversations/message-role.enum';
import { createLilkaSqliteDataSource } from '../../../../shared/lilka-sqlite-test-db';
import { createPinoLoggerMock } from '../../../../utils/logger.mock';

for (const controller of ['generative', 'closed'] as const) {
  test.each([
    undefined,
    'Summarize with global model',
  ])(`manual compaction outside ALS preserves a real checkpoint without borrowing models for ${controller} policy, focus %s (CRU-04/27)`, async (focusInstruction) => {
    const db = await createLilkaSqliteDataSource().initialize();
    try {
      const logger = createPinoLoggerMock();
      const conversation = await db
        .getRepository(ConversationEntity)
        .save({ title: 'Manual compact', kind: ConversationKind.AGENT, targetId: crypto.randomUUID() });
      const history = await db.getRepository(MessageEntity).save(
        ['Remember the code COPPER-417', 'The persisted code is COPPER-417', 'Latest user turn', 'Latest assistant turn'].map((content, index) => ({
          conversationId: conversation.id,
          role: index % 2 === 0 ? MessageRole.USER : MessageRole.ASSISTANT,
          content,
          createdAt: new Date(1_700_000_000_000 + index * 1000),
        })),
      );
      const checkpoints = new ContextCheckpointService(
        logger as never,
        db,
        db.getRepository(ContextCheckpointEntity),
        db.getRepository(ContextCheckpointPointerEntity),
        new TraceRedactionService(),
      );
      const messages = new MessagesRepositoryAdapter(db.getRepository(MessageEntity), logger as never);
      const window = new ConversationHistoryWindowService({ lilkaAiHistoryMaxMessages: 100 } as never, logger as never);
      const behavior = { resolve: async () => ({ enabled: true, prompts: { modelId: 'global-background-model' } }) };
      const compaction = new ConversationCompactionService(window, checkpoints, logger as never, { get: () => undefined } as never, behavior as never);
      let modelResolutions = 0;
      let globalModelLookups = 0;
      const model = { id: '11111111-1111-4111-8111-111111111111', name: 'Legacy model', provider: { name: 'lmstudio' } };
      const prepare = new PrepareConversationContextUseCase(
        window,
        messages,
        checkpoints,
        compaction,
        {
          getModelInstanceAsync: async () => {
            modelResolutions++;
            throw new Error('Unconfigured inference');
          },
        } as never,
        logger as never,
        behavior as never,
        {
          findById: async () => {
            globalModelLookups++;
            return model;
          },
        } as never,
      );
      const policy = CognitivePolicySchema.parse({
        version: 1,
        controller,
        routes: { loop: { engines: [{ kind: 'model', id: model.id }] }, generation: { engines: [{ kind: 'model', id: model.id }] } },
      });
      const router = new MessageRouter(
        logger as never,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
        {
          queryAgentById: async () => ({
            id: conversation.targetId,
            type: AgentType.INTERNAL,
            executionStrategy: 'system_2_only',
            cognitivePolicy: policy,
            model,
          }),
        } as never,
        prepare,
        { findConversationById: async () => conversation } as never,
      );
      const result = await router.compactConversationContextNow({ conversationId: conversation.id, focusInstruction });
      expect(modelResolutions).toBe(0);
      expect(globalModelLookups).toBe(0);
      expect(result?.summary).toContain('COPPER-417');
      expect(result?.fallbackUsed).toBe(true);
      expect(result?.sourceMessageIds).toEqual(history.slice(0, 2).map((message) => message.id));
      expect((await messages.findContextHistoryByConversationId(conversation.id)).map((message) => message.id)).toEqual(
        history.slice(2).map((message) => message.id),
      );
      expect(await messages.findHistoryByConversationId(conversation.id)).toHaveLength(4);
      const restored = await checkpoints.findActive('conversation', conversation.id);
      expect(restored?.id).toBe(result?.id);
      expect(restored?.modelMetadata).toMatchObject({
        cognitivePolicySource: 'explicit',
        compactionMode: 'deterministic',
        backend: 'model',
        modelId: null,
        modelName: null,
        provider: null,
      });
    } finally {
      await db.destroy();
    }
  });
}

test('legacy manual compaction keeps the configured global model override (CRU-04)', async () => {
  const legacyModel = { id: '11111111-1111-4111-8111-111111111111', name: 'Legacy model', provider: { name: 'lmstudio' } };
  const globalModel = { ...legacyModel, name: 'Configured compaction model' };
  const legacyInstance = { marker: 'legacy' };
  const globalInstance = { marker: 'global' };
  const resolvedModels: string[] = [];
  const usedModels: unknown[] = [];
  const service = new PrepareConversationContextUseCase(
    {} as never,
    {
      findHistoryByConversationId: async () => ['old-user', 'old-assistant', 'latest-user', 'latest-assistant'].map((id) => ({ id, content: id })),
      markMessagesExcludedFromContext: async () => undefined,
    } as never,
    { findActive: async () => null } as never,
    {
      compact: async (input: { agentModel: unknown }) => {
        usedModels.push(input.agentModel);
        return { id: 'checkpoint', summary: 'summary' };
      },
    } as never,
    {
      getModelInstanceAsync: async (model: { name: string }) => {
        resolvedModels.push(model.name);
        return model.name === globalModel.name ? globalInstance : legacyInstance;
      },
    } as never,
    createPinoLoggerMock() as never,
    { resolve: async () => ({ enabled: true, prompts: { modelId: globalModel.id } }) } as never,
    { findById: async () => globalModel } as never,
  );
  await service.compactNow({ conversationId: crypto.randomUUID(), backend: 'model', model: legacyModel as never, cognitivePolicy: null });
  expect(resolvedModels).toEqual([legacyModel.name, globalModel.name]);
  expect(usedModels).toEqual([globalInstance]);
});
