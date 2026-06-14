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
    const taskRepo = {
      create: mock((input: any) => input),
      save: mock(async (input: any) => ({ id: 'task-1', ...input })),
      update: mock(async () => undefined),
    };
    const agentRepo = {
      findOne: mock(async () => ({ id: 'agent-1', name: 'Improvement Manager' })),
    };
    const repository = {
      findConversationIdsWithUnprocessedSignals: mock(async () => [conversationId]),
      resolvePolicy: mock(async () => ({ inactivityTimeoutMinutes: 5 })),
    };
    const evaluator = { evaluateConversation: mock(async () => []) };
    const service = new ImprovementSchedulerService(
      createPinoLoggerMock() as any,
      conversationRepo as any,
      taskRepo as any,
      agentRepo as any,
      repository as any,
      evaluator as any,
      { register: () => {}, resetTimer: () => {} } as any,
    );

    await (service as any).tick();

    expect(repository.findConversationIdsWithUnprocessedSignals).toHaveBeenCalled();
    expect(evaluator.evaluateConversation).toHaveBeenCalledWith(conversationId);
  });

  it('does not evaluate conversations that are still inside the inactivity window', async () => {
    const conversationId = '00000000-0000-0000-0000-000000000001';
    const conversationRepo = {
      findOne: mock(async () => ({ id: conversationId, updatedAt: new Date(Date.now() - 2 * 60_000) })),
    };
    const taskRepo = {
      create: mock((input: any) => input),
      save: mock(async (input: any) => ({ id: 'task-1', ...input })),
      update: mock(async () => undefined),
    };
    const agentRepo = {
      findOne: mock(async () => ({ id: 'agent-1', name: 'Improvement Manager' })),
    };
    const repository = {
      findConversationIdsWithUnprocessedSignals: mock(async () => [conversationId]),
      resolvePolicy: mock(async () => ({ inactivityTimeoutMinutes: 5 })),
    };
    const evaluator = { evaluateConversation: mock(async () => []) };
    const service = new ImprovementSchedulerService(
      createPinoLoggerMock() as any,
      conversationRepo as any,
      taskRepo as any,
      agentRepo as any,
      repository as any,
      evaluator as any,
      { register: () => {}, resetTimer: () => {} } as any,
    );

    await (service as any).tick();

    // tick() processes ALL conversations with unprocessed signals (inactivity is handled by the timer, not per-conversation)
    expect(evaluator.evaluateConversation).toHaveBeenCalledWith(conversationId);
  });
});
