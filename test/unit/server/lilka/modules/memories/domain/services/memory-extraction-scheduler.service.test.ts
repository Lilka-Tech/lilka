import { describe, expect, it, mock } from 'bun:test';
import { MemoryExtractionSchedulerService } from '@/server/lilka/memories/domain/services/memory-extraction-scheduler.service';
import { MemoryScopeType } from '@/server/shared/enums/memories/memory-scope-type.enum';
import { TaskStatus } from '@/server/shared/enums/workflows/task-status.enum';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

const conversationId = '00000000-0000-0000-0000-000000000001';
const memoryAgentId = '00000000-0000-0000-0000-000000000009';

function createQueryBuilder(conversations: any[]) {
  return {
    select: mock(function (this: any) {
      return this;
    }),
    addSelect: mock(function (this: any) {
      return this;
    }),
    innerJoin: mock(function (this: any) {
      return this;
    }),
    groupBy: mock(function (this: any) {
      return this;
    }),
    addGroupBy: mock(function (this: any) {
      return this;
    }),
    having: mock(function (this: any) {
      return this;
    }),
    andHaving: mock(function (this: any) {
      return this;
    }),
    orderBy: mock(function (this: any) {
      return this;
    }),
    limit: mock(function (this: any) {
      return this;
    }),
    getRawMany: mock(async () => conversations.map((conversation) => ({ conversationId: conversation.id }))),
  };
}

function createService(overrides: Record<string, any> = {}) {
  const queryBuilder = createQueryBuilder(overrides.conversations ?? [{ id: conversationId, updatedAt: new Date(Date.now() - 15 * 60_000) }]);
  const conversationRepo = {
    createQueryBuilder: mock(() => queryBuilder),
    update: mock(async () => undefined),
    ...overrides.conversationRepo,
  };
  const taskRepo = {
    create: mock((input: any) => input),
    save: mock(async (input: any) => ({ id: 'task-1', ...input })),
    update: mock(async () => undefined),
    ...overrides.taskRepo,
  };
  const memoryRepository = {
    findScopeSetting: mock(async () => ({
      config: {
        autoExtractionEnabled: true,
        inactivityTimeoutMinutes: 5,
        extractionCronExpression: '*/2 * * * *',
      },
    })),
    queryScopesWithActiveMemories: mock(async () => []),
    findProfile: mock(async () => null),
    upsertScopeSetting: mock(async () => null),
    ...overrides.memoryRepository,
  };
  const config = {
    agentId: memoryAgentId,
    model: { name: 'test-model', provider: { name: 'fake' } },
    systemPrompt: 'Manage memories.',
  };
  const evaluator = {
    queryConfig: mock(async () => config),
    evaluateConversation: mock(async () => ({ processed: true, changes: [{ type: 'memory-created', title: 'Preference' }] })),
    ...overrides.evaluator,
  };
  const consolidationEvaluator = {
    consolidateScope: mock(async () => ({ processed: true, changes: [{ type: 'profile-updated' }] })),
    ...overrides.consolidationEvaluator,
  };

  const service = new MemoryExtractionSchedulerService(
    createPinoLoggerMock() as any,
    conversationRepo as any,
    taskRepo as any,
    memoryRepository as any,
    evaluator as any,
    consolidationEvaluator as any,
  );

  return { service, queryBuilder, conversationRepo, taskRepo, memoryRepository, evaluator, consolidationEvaluator, config };
}

describe('MemoryExtractionSchedulerService', () => {
  it('extracts inactive conversations and marks them as processed', async () => {
    const { service, conversationRepo, taskRepo, memoryRepository, evaluator } = createService();

    await (service as any).tick();

    expect(memoryRepository.findScopeSetting).toHaveBeenCalledWith({ scopeType: MemoryScopeType.USER, scopeId: null });
    expect(evaluator.evaluateConversation).toHaveBeenCalledWith(conversationId, expect.objectContaining({ agentId: memoryAgentId }));
    expect(conversationRepo.update).toHaveBeenCalledWith(conversationId, expect.objectContaining({ lastMemoryExtractionAt: expect.any(Date) }));
    expect(taskRepo.update).toHaveBeenCalledWith(
      'task-1',
      expect.objectContaining({
        status: TaskStatus.COMPLETED,
        output: expect.stringContaining('Changes: 1'),
      }),
    );
  });

  it('requires both latest message activity and conversation activity to be inactive before extraction', async () => {
    const { service, queryBuilder } = createService();

    await (service as any).tick();

    expect(queryBuilder.select).toHaveBeenCalledWith('conversation.id', 'conversationId');
    expect(queryBuilder.addSelect).toHaveBeenCalledWith('MAX(message.createdAt)', 'sourceActivityAt');
    expect(queryBuilder.innerJoin).toHaveBeenCalledWith(expect.any(Function), 'message', 'message.conversationId = conversation.id');
    expect(queryBuilder.groupBy).toHaveBeenCalledWith('conversation.id');
    expect(queryBuilder.addGroupBy).toHaveBeenCalledWith('conversation.updatedAt');
    expect(queryBuilder.addGroupBy).toHaveBeenCalledWith('conversation.lastMemoryExtractionAt');
    expect(queryBuilder.having).toHaveBeenCalledWith('MAX(message.createdAt) <= :cutoff', expect.objectContaining({ cutoff: expect.any(Date) }));
    expect(queryBuilder.andHaving).toHaveBeenCalledWith('conversation.updatedAt <= :cutoff');
    expect(queryBuilder.andHaving).toHaveBeenCalledWith(
      '(conversation.lastMemoryExtractionAt IS NULL OR conversation.lastMemoryExtractionAt < MAX(message.createdAt))',
    );
    expect(queryBuilder.orderBy).toHaveBeenCalledWith('sourceActivityAt', 'ASC');
    expect(queryBuilder.limit).toHaveBeenCalledWith(20);
  });

  it('does not query conversations when Memory Manager has no model config', async () => {
    const { service, conversationRepo, evaluator } = createService({
      evaluator: {
        queryConfig: mock(async () => null),
      },
    });

    await (service as any).tick();

    expect(conversationRepo.createQueryBuilder).not.toHaveBeenCalled();
    expect(evaluator.evaluateConversation).not.toHaveBeenCalled();
  });

  it('consolidates scopes with granular memories newer than their principal profile', async () => {
    const latestMemoryAt = new Date(Date.now() - 60_000);
    const { service, memoryRepository, consolidationEvaluator } = createService({
      conversations: [],
      memoryRepository: {
        findScopeSetting: mock(async () => ({
          enabled: true,
          lastConsolidationAt: new Date(Date.now() - 10 * 60_000),
          config: {
            autoExtractionEnabled: true,
            autoConsolidationEnabled: true,
            inactivityTimeoutMinutes: 5,
            extractionCronExpression: '*/2 * * * *',
          },
        })),
        queryScopesWithActiveMemories: mock(async () => [
          { scopeType: MemoryScopeType.AGENT, scopeId: '00000000-0000-0000-0000-000000000002', latestMemoryAt },
        ]),
        findProfile: mock(async () => ({ updatedAt: new Date(Date.now() - 10 * 60_000) })),
        upsertScopeSetting: mock(async () => null),
      },
    });

    await (service as any).tick();

    expect(consolidationEvaluator.consolidateScope).toHaveBeenCalledWith(
      expect.objectContaining({ scopeType: MemoryScopeType.AGENT, latestMemoryAt }),
      expect.objectContaining({ agentId: memoryAgentId }),
    );
    expect(memoryRepository.upsertScopeSetting).toHaveBeenCalledWith(
      expect.objectContaining({
        scopeType: MemoryScopeType.AGENT,
        scopeId: '00000000-0000-0000-0000-000000000002',
        lastConsolidationAt: expect.any(Date),
      }),
    );
  });
});
