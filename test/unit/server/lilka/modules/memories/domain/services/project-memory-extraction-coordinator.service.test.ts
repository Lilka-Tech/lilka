import { describe, expect, it, mock } from 'bun:test';
import { ProjectMemoryExtractionCoordinatorService } from '@/server/lilka/memories/domain/services/project-memory-extraction-coordinator.service';
import { MemoryExtractionStatus } from '@/server/shared/enums/memories/memory-extraction-status.enum';
import { MemoryScopeType } from '@/server/shared/enums/memories/memory-scope-type.enum';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

const conversationId = '00000000-0000-0000-0000-000000000001';
const projectId = '00000000-0000-0000-0000-000000000002';

function createService(overrides: Record<string, any> = {}) {
  const sourceUpdatedAt = new Date('2026-08-21T10:00:00.000Z');
  const dataSource = { query: mock(async () => []) };
  const conversations = {
    findOne: mock(async () => ({
      id: conversationId,
      projectId,
      updatedAt: sourceUpdatedAt,
      memoryExtractionStatus: MemoryExtractionStatus.IDLE,
      memoryExtractionSourceUpdatedAt: null,
    })),
    ...overrides.conversations,
  };
  const evaluator = {
    evaluateConversation: mock(async () => ({
      processed: true,
      changes: [{ type: 'profile-updated', id: 'profile-1', scopeType: MemoryScopeType.PROJECT, scopeId: projectId }],
    })),
    ...overrides.evaluator,
  };
  const memories = { findProfile: mock(async () => ({ id: 'profile-1', version: 4 })), ...overrides.memories };
  const service = new ProjectMemoryExtractionCoordinatorService(
    createPinoLoggerMock() as any,
    dataSource as any,
    conversations as any,
    evaluator as any,
    memories as any,
  );
  return { service, dataSource, conversations, evaluator, memories };
}

describe('ProjectMemoryExtractionCoordinatorService', () => {
  it('records running and completed status with policy and profile provenance', async () => {
    const { service, dataSource, evaluator, memories } = createService();

    await service.run(conversationId as any);

    expect(evaluator.evaluateConversation).toHaveBeenCalledWith(conversationId);
    expect(memories.findProfile).toHaveBeenCalledWith({ scopeType: MemoryScopeType.PROJECT, scopeId: projectId });
    expect(dataSource.query).toHaveBeenCalledTimes(2);
    expect(dataSource.query.mock.calls[0][1]).toContain(MemoryExtractionStatus.RUNNING);
    expect(dataSource.query.mock.calls[1][1]).toContain(MemoryExtractionStatus.COMPLETED);
    expect(dataSource.query.mock.calls[1][1]).toContain('profile-1');
    expect(dataSource.query.mock.calls[1][1]).toContain(4);
  });

  it('records a transparent failure without marking the source revision as processed', async () => {
    const { service, dataSource } = createService({
      evaluator: { evaluateConversation: mock(async () => ({ processed: false, changes: [], skippedReason: 'memory-manager-model-missing' })) },
    });

    await service.run(conversationId as any);

    expect(dataSource.query).toHaveBeenCalledTimes(2);
    expect(dataSource.query.mock.calls[1][1]).toContain(MemoryExtractionStatus.FAILED);
    expect(dataSource.query.mock.calls[1][1]).toContain('memory-manager-model-missing');
  });

  it('does not reprocess a conversation whose current revision already completed', async () => {
    const updatedAt = new Date('2026-08-21T10:00:00.000Z');
    const { service, dataSource, evaluator } = createService({
      conversations: {
        findOne: mock(async () => ({
          id: conversationId,
          projectId,
          updatedAt,
          memoryExtractionStatus: MemoryExtractionStatus.COMPLETED,
          memoryExtractionSourceUpdatedAt: updatedAt,
        })),
      },
    });

    await service.run(conversationId as any);

    expect(evaluator.evaluateConversation).not.toHaveBeenCalled();
    expect(dataSource.query).not.toHaveBeenCalled();
  });

  it('schedules the conversation linked to a completed task', async () => {
    const { service, conversations } = createService({ conversations: { findOne: mock(async () => ({ id: conversationId })) } });
    const schedule = mock(() => undefined);
    service.schedule = schedule;

    await service.scheduleLinkedTask('00000000-0000-0000-0000-000000000009');

    expect(conversations.findOne).toHaveBeenCalled();
    expect(schedule).toHaveBeenCalledWith(conversationId);
  });
});
