import { describe, expect, it, mock } from 'bun:test';
import { settleActiveChildConversationTasks } from '@/cli/commands/run/executors';
import { TaskRepository } from '@/server/lilka/tasks/domain/repositories/task.repository';
import { TaskAbortRegistryService } from '@/server/lilka/tasks/domain/services/task-abort-registry.service';
import { TaskLiveEventService } from '@/server/lilka/tasks/domain/services/task-live-event.service';
import { CancelTaskUseCase } from '@/server/lilka/tasks/domain/use-cases/cancel-task.use-case';
import { TaskStatus } from '@/server/shared/enums/workflows/task-status.enum';
import { createPinoLoggerMock } from '../../utils/logger.mock';

function makeApp(deps: { taskRepository: any; abortRegistry: any; cancelTask: any; liveEvents: any }) {
  return {
    get: (token: any) => {
      if (token === TaskRepository) return deps.taskRepository;
      if (token === TaskAbortRegistryService) return deps.abortRegistry;
      if (token === CancelTaskUseCase) return deps.cancelTask;
      if (token === TaskLiveEventService) return deps.liveEvents;
      return undefined;
    },
  } as any;
}

describe('CLI settleActiveChildConversationTasks', () => {
  it('awaits a child Line task that completes during the grace window without cancelling it', async () => {
    const liveEvents = new TaskLiveEventService(createPinoLoggerMock() as any);
    const childTask = {
      id: 'child-1',
      projectId: 'proj-1',
      status: TaskStatus.RUNNING,
      context: { originConversationId: 'conv-1' },
    };
    const taskRepository = {
      findAll: mock(async () => [childTask]),
      findById: mock(async () => childTask),
    };
    const abortRegistry = { abort: mock(() => {}) };
    const cancelTask = { execute: mock(async () => null) };
    const receivedEvents: any[] = [];
    const stderrLines: string[] = [];

    setTimeout(() => {
      childTask.status = TaskStatus.COMPLETED;
      liveEvents.publish('child-1', {
        source: 'task',
        kind: 'task.completed',
        type: 'done',
        taskId: 'child-1',
        status: TaskStatus.COMPLETED,
      });
    }, 20);

    const outcome = await settleActiveChildConversationTasks(
      makeApp({ taskRepository, abortRegistry, cancelTask, liveEvents }),
      'proj-1',
      'conv-1',
      { timedOut: false, cancelled: false },
      { quiet: false },
      {
        runtime: {} as any,
        io: { stdoutWrite: () => {}, stderrWrite: (line) => stderrLines.push(line) },
        signal: new AbortController().signal,
      },
      {
        onStart: () => {},
        onChatChunk: () => {},
        onTaskEvent: (ev) => receivedEvents.push(ev),
        onComplete: () => {},
      },
      500,
    );

    expect(outcome).toEqual({ awaited: 1, cancelled: 0 });
    expect(receivedEvents).toHaveLength(1);
    expect(abortRegistry.abort).not.toHaveBeenCalled();
    expect(cancelTask.execute).not.toHaveBeenCalled();
    expect(stderrLines.join('')).toContain('Waiting up to 500ms');
    liveEvents.onModuleDestroy();
  });

  it('deterministically cancels unfinished child Line tasks after grace window elapses on normal chat exit', async () => {
    const liveEvents = new TaskLiveEventService(createPinoLoggerMock() as any);
    const childTask = {
      id: 'child-stuck',
      projectId: 'proj-1',
      status: TaskStatus.RUNNING,
      context: { originConversationId: 'conv-1' },
    };
    const taskRepository = {
      findAll: mock(async () => [childTask]),
      findById: mock(async () => childTask),
    };
    const abortRegistry = { abort: mock(() => {}) };
    const cancelTask = {
      execute: mock(async () => {
        childTask.status = TaskStatus.CANCELLED;
        return childTask;
      }),
    };
    const stderrLines: string[] = [];

    const outcome = await settleActiveChildConversationTasks(
      makeApp({ taskRepository, abortRegistry, cancelTask, liveEvents }),
      'proj-1',
      'conv-1',
      { timedOut: false, cancelled: false },
      { quiet: false },
      {
        runtime: {} as any,
        io: { stdoutWrite: () => {}, stderrWrite: (line) => stderrLines.push(line) },
        signal: new AbortController().signal,
      },
      {
        onStart: () => {},
        onChatChunk: () => {},
        onTaskEvent: () => {},
        onComplete: () => {},
      },
      30,
    );

    expect(outcome).toEqual({ awaited: 0, cancelled: 1 });
    expect(abortRegistry.abort).toHaveBeenCalledWith('child-stuck');
    expect(cancelTask.execute).toHaveBeenCalledTimes(1);
    expect(cancelTask.execute.mock.calls[0][1]).toMatchObject({ reason: 'parent_completed' });
    expect(stderrLines.join('')).toContain('Cleanly cancelled 1 unfinished child Line task(s)');
    liveEvents.onModuleDestroy();
  });

  it('cancels active child Line tasks immediately when parent CLI run timed out or was cancelled', async () => {
    const liveEvents = new TaskLiveEventService(createPinoLoggerMock() as any);
    const childTask = {
      id: 'child-timeout',
      projectId: 'proj-1',
      status: TaskStatus.PENDING,
      context: { originConversationId: 'conv-1' },
    };
    const taskRepository = {
      findAll: mock(async () => [childTask]),
      findById: mock(async () => childTask),
    };
    const abortRegistry = { abort: mock(() => {}) };
    const cancelTask = { execute: mock(async () => null) };

    const outcome = await settleActiveChildConversationTasks(
      makeApp({ taskRepository, abortRegistry, cancelTask, liveEvents }),
      'proj-1',
      'conv-1',
      { timedOut: true, cancelled: false },
      { quiet: true },
      {
        runtime: {} as any,
        io: { stdoutWrite: () => {}, stderrWrite: () => {} },
        signal: new AbortController().signal,
      },
      {
        onStart: () => {},
        onChatChunk: () => {},
        onTaskEvent: () => {},
        onComplete: () => {},
      },
    );

    expect(outcome).toEqual({ awaited: 0, cancelled: 1 });
    expect(abortRegistry.abort).toHaveBeenCalledWith('child-timeout');
    expect(cancelTask.execute.mock.calls[0][1]).toMatchObject({ reason: 'timeout' });
    liveEvents.onModuleDestroy();
  });
});
