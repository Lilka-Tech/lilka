import { afterEach, describe, expect, it, mock } from 'bun:test';
import { ConversationGenerationRunService } from '@/server/lilka/messages/domain/services/conversation-generation-run.service';
import { TaskExecutionRecoveryService } from '@/server/lilka/tasks/domain/services/task-execution-recovery.service';
import { TaskLiveEventService } from '@/server/lilka/tasks/domain/services/task-live-event.service';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('1.11 — background interval timers call .unref() so headless processes exit cleanly', () => {
  const originalSetInterval = globalThis.setInterval;
  const originalClearInterval = globalThis.clearInterval;

  afterEach(() => {
    globalThis.setInterval = originalSetInterval;
    globalThis.clearInterval = originalClearInterval;
  });

  function installIntervalSpy() {
    const unrefCalls: number[] = [];
    const clearCalls: unknown[] = [];
    let nextId = 1;
    globalThis.setInterval = ((..._args: unknown[]) => {
      const id = nextId++;
      return {
        id,
        unref: mock(() => {
          unrefCalls.push(id);
        }),
      };
    }) as unknown as typeof setInterval;
    globalThis.clearInterval = ((handle: unknown) => {
      clearCalls.push(handle);
    }) as unknown as typeof clearInterval;
    return { unrefCalls, clearCalls };
  }

  it('calls .unref() on ConversationGenerationRunService cleanupTimer', () => {
    const { unrefCalls, clearCalls } = installIntervalSpy();
    const service = new ConversationGenerationRunService(
      { execute: async function* () {} } as never,
      {} as never,
      { acquireGeneration() {}, releaseGeneration() {} } as never,
      { cancelPending() {}, getPending: () => null, assertValidResponse() {}, submitResponse() {} } as never,
      createPinoLoggerMock() as never,
    );
    try {
      expect(unrefCalls).toHaveLength(1);
    } finally {
      service.onModuleDestroy();
    }
    expect(clearCalls).toHaveLength(1);
  });

  it('calls .unref() on TaskLiveEventService cleanupTimer', () => {
    const { unrefCalls, clearCalls } = installIntervalSpy();
    const service = new TaskLiveEventService(createPinoLoggerMock() as never);
    try {
      expect(unrefCalls).toHaveLength(1);
    } finally {
      service.onModuleDestroy();
    }
    expect(clearCalls).toHaveLength(1);
  });

  it('calls .unref() on TaskExecutionRecoveryService recoveryTimer', async () => {
    const { unrefCalls, clearCalls } = installIntervalSpy();
    const service = new TaskExecutionRecoveryService(
      createPinoLoggerMock() as never,
      { findStaleRunningExecutions: async () => [] } as never,
      { publishTask() {} } as never,
      { execute: async () => {} } as never,
    );
    try {
      await service.runPostListenBootstrap();
      expect(unrefCalls).toHaveLength(1);
    } finally {
      service.onModuleDestroy();
    }
    expect(clearCalls).toHaveLength(1);
  });
});
