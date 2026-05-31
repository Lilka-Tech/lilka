import { describe, expect, it, mock } from 'bun:test';
import { ImprovementSchedulerService } from '@/server/lilka/improvements/domain/services/improvement-scheduler.service';
import { MemoryScopeType } from '@/server/shared/enums/memories/memory-scope-type.enum';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('ImprovementSchedulerService', () => {
  it('evaluates conversations whose unprocessed signals are past the inactivity policy', async () => {
    const conversationId = '00000000-0000-0000-0000-000000000001';
    const conversationRepo = {
      findOne: mock(async () => ({ id: conversationId, updatedAt: new Date(Date.now() - 6 * 60_000) })),
    };
    const repository = {
      findConversationIdsWithUnprocessedSignals: mock(async () => [conversationId]),
      resolvePolicy: mock(async () => ({ inactivityTimeoutMinutes: 5 })),
    };
    const evaluator = { evaluateConversation: mock(async () => []) };
    const service = new ImprovementSchedulerService(createPinoLoggerMock() as any, conversationRepo as any, repository as any, evaluator as any);

    await (service as any).tick();

    expect(repository.resolvePolicy).toHaveBeenCalledWith({ scopeType: MemoryScopeType.CONVERSATION, scopeId: conversationId });
    expect(evaluator.evaluateConversation).toHaveBeenCalledWith(conversationId);
  });

  it('does not evaluate conversations that are still inside the inactivity window', async () => {
    const conversationId = '00000000-0000-0000-0000-000000000001';
    const conversationRepo = {
      findOne: mock(async () => ({ id: conversationId, updatedAt: new Date(Date.now() - 2 * 60_000) })),
    };
    const repository = {
      findConversationIdsWithUnprocessedSignals: mock(async () => [conversationId]),
      resolvePolicy: mock(async () => ({ inactivityTimeoutMinutes: 5 })),
    };
    const evaluator = { evaluateConversation: mock(async () => []) };
    const service = new ImprovementSchedulerService(createPinoLoggerMock() as any, conversationRepo as any, repository as any, evaluator as any);

    await (service as any).tick();

    expect(evaluator.evaluateConversation).not.toHaveBeenCalled();
  });
});
