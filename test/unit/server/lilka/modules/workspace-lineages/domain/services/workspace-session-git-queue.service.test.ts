import { describe, expect, it } from 'bun:test';
import { WorkspaceSessionGitQueueService } from '@/server/lilka/workspace-lineages/domain/services/workspace-session-git-queue.service';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('WorkspaceSessionGitQueueService', () => {
  it('serializes Git boundaries without serializing agent execution', async () => {
    const queue = new WorkspaceSessionGitQueueService(createPinoLoggerMock() as never);
    const events: string[] = [];
    let releaseFirst!: () => void;
    let firstStarted!: () => void;
    const firstGate = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });
    const started = new Promise<void>((resolve) => {
      firstStarted = resolve;
    });
    const first = queue.runExclusive('session-1', async () => {
      events.push('first:start');
      firstStarted();
      await firstGate;
      events.push('first:end');
    });
    const second = queue.runExclusive('session-1', async () => {
      events.push('second:start');
      events.push('second:end');
    });

    await started;
    expect(events).toEqual(['first:start']);
    releaseFirst();
    await Promise.all([first, second]);
    expect(events).toEqual(['first:start', 'first:end', 'second:start', 'second:end']);
  });

  it('normalizes multi-key acquisition order before running the operation', async () => {
    const queue = new WorkspaceSessionGitQueueService(createPinoLoggerMock() as never);
    const acquisitionOrder: string[] = [];
    const original = queue.runExclusive.bind(queue);
    queue.runExclusive = ((key: string, operation: () => Promise<unknown>) => {
      acquisitionOrder.push(key);
      return original(key, operation);
    }) as typeof queue.runExclusive;

    await queue.runExclusiveMany(['repo:z', 'repo:a', 'repo:z', 'repo:m'], async () => undefined);

    expect(acquisitionOrder).toEqual(['repo:a', 'repo:m', 'repo:z']);
  });
});
