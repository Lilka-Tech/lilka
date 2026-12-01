import { describe, expect, it } from 'bun:test';
import { QueryTaskExecutionTimelineUseCase } from '@/server/lilka/tasks/domain/use-cases/query-task-execution-timeline.use-case';
import { TaskExecutionTimelineResponseSchema } from '@/server/lilka/tasks/inbound/dtos/task.dto';
import { toTaskExecutionTimelineResponse } from '@/server/lilka/tasks/inbound/mappers/task-execution-timeline.mapper';
import { MessageRole } from '@/server/shared/enums/conversations/message-role.enum';
import { TaskStatus } from '@/server/shared/enums/workflows/task-status.enum';
import { TaskType } from '@/server/shared/enums/workflows/task-type.enum';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('QueryTaskExecutionTimelineUseCase', () => {
  it('returns serializable timeline events without embedding raw task entities', async () => {
    const task = {
      id: 'task-1',
      type: TaskType.AGENCY,
      status: TaskStatus.COMPLETED,
      input: 'Run this',
      output: 'Done',
      agencyId: 'agency-1',
      agency: {
        id: 'agency-1',
        name: 'Test Agency',
        description: 'desc',
        steps: [{ id: 'step-1', name: 'Draft', order: 0, agent: { id: 'agent-1', name: 'Writer' } }],
      },
      stepExecutions: [
        {
          stepId: 'step-1',
          stepName: 'Draft',
          input: 'Run this',
          output: 'Done',
          status: 'completed',
          attempt: 1,
          startedAt: '2026-01-01T00:00:01.000Z',
          completedAt: '2026-01-01T00:00:02.000Z',
        },
      ],
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
      updatedAt: new Date('2026-01-01T00:00:03.000Z'),
    } as const;

    const useCase = new QueryTaskExecutionTimelineUseCase(
      createPinoLoggerMock() as any,
      {
        findById: async () => task,
      } as any,
      {
        queryTaskHistory: async () => [
          {
            id: 'msg-1',
            taskId: 'task-1',
            stepId: 'step-1',
            role: 'assistant',
            streamParts: [{ type: 'text-delta', text: 'Done' }],
            createdAt: new Date('2026-01-01T00:00:02.000Z'),
          },
        ],
      } as any,
    );

    const timeline = await useCase.execute('task-1');
    expect(timeline).not.toBeNull();

    const response = toTaskExecutionTimelineResponse(timeline!);

    expect(() => JSON.stringify(response)).not.toThrow();
    expect(response.events.every((event) => !event.task)).toBe(true);

    const parsed = TaskExecutionTimelineResponseSchema.parse(response);
    expect(parsed.messages).toHaveLength(1);
    expect(parsed.events.length).toBeGreaterThan(0);
  });

  it('sanitizes error stream parts and prompt content with undefined fields', async () => {
    const task = {
      id: 'task-2',
      type: TaskType.AGENCY,
      status: TaskStatus.COMPLETED,
      input: 'Run this',
      output: '',
      agencyId: 'agency-1',
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
      updatedAt: new Date('2026-01-01T00:00:03.000Z'),
    } as const;

    const useCase = new QueryTaskExecutionTimelineUseCase(
      createPinoLoggerMock() as any,
      {
        findById: async () => task,
      } as any,
      {
        queryTaskHistory: async () => [
          {
            id: 'msg-user',
            taskId: 'task-2',
            stepId: 'step-1',
            role: MessageRole.USER,
            content: [{ type: 'text', text: 'Hello', dataUrl: undefined }],
            createdAt: new Date('2026-01-01T00:00:01.000Z'),
          },
          {
            id: 'msg-assistant',
            taskId: 'task-2',
            stepId: 'step-1',
            role: MessageRole.ASSISTANT,
            streamParts: [{ type: 'error', error: { message: 'Free promotion has ended' } }],
            createdAt: new Date('2026-01-01T00:00:02.000Z'),
          },
        ],
      } as any,
    );

    const timeline = await useCase.execute('task-2');
    expect(timeline).not.toBeNull();

    const response = toTaskExecutionTimelineResponse(timeline!);
    expect(() => JSON.stringify(response)).not.toThrow();

    const parsed = TaskExecutionTimelineResponseSchema.parse(response);
    expect(parsed.messages[0]?.content).toEqual([{ type: 'text', text: 'Hello' }]);
    expect(parsed.messages[1]?.streamParts?.[0]).toEqual({
      type: 'error',
      message: 'Free promotion has ended',
    });
  });
});

it('U09 presentation-only timeline reads SQL metadata and journal replay owns messages, without calling full hydration', async () => {
  let fullReads = 0,
    historyReads = 0;
  const task = { id: 'fixture-task', status: 'running', input: 'metadata', createdAt: new Date(), updatedAt: new Date(), stepExecutions: [] };
  const useCase = new QueryTaskExecutionTimelineUseCase(
    { debug() {} } as never,
    {
      findMetadataById: async () => task,
      findById: async () => {
        fullReads++;
        return task;
      },
    } as never,
    {
      queryTaskHistory: async () => {
        historyReads++;
        return [];
      },
    } as never,
  );
  const result = await useCase.execute(task.id, true);
  expect(result?.messages).toEqual([]);
  expect(result?.isLive).toBe(true);
  expect(result?.task).toBe(task);
  expect(fullReads).toBe(0);
  expect(historyReads).toBe(0);
});
