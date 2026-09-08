import { describe, expect, it } from 'bun:test';
import {
  CreateTaskSchema,
  DeleteTaskResponseSchema,
  QueryTaskCommentsInput,
  QueryTasksInput,
  TaskResponseSchema,
  TaskStatusEnum,
} from '@/server/lilka/tasks/inbound/dtos/task.dto';
import { TaskStatus } from '@/server/shared/enums/workflows/task-status.enum';
import { TaskType } from '@/server/shared/enums/workflows/task-type.enum';

const taskResponse = {
  id: '550e8400-e29b-41d4-a716-446655440001',
  type: TaskType.AGENCY,
  agencyId: '550e8400-e29b-41d4-a716-446655440000',
  stepId: null,
  commandId: null,
  agentId: null,
  targetStepId: null,
  dependsOnTaskId: null,
  input: 'do something',
  output: 'final answer',
  status: TaskStatus.COMPLETED,
  completedStepIds: ['550e8400-e29b-41d4-a716-446655440002'],
  stepExecutions: [
    {
      stepId: '550e8400-e29b-41d4-a716-446655440002',
      stepName: 'Build',
      parentStepId: null,
      agentId: '550e8400-e29b-41d4-a716-446655440003',
      agentName: 'Builder',
      agentVersionId: '550e8400-e29b-41d4-a716-446655440004',
      agentVersionLabel: 'v1',
      input: 'do something',
      output: 'done',
      status: TaskStatus.COMPLETED,
      attempt: 1,
      startedAt: '2026-05-29T10:00:00.000Z',
      completedAt: '2026-05-29T10:01:00.000Z',
      validation: {
        status: 'approved',
        feedback: 'ok',
        updatedAt: '2026-05-29T10:02:00.000Z',
      },
    },
  ],
  agencyVersionId: '550e8400-e29b-41d4-a716-446655440005',
  agencyVersionLabel: 'current',
  agentVersions: [
    {
      stepId: '550e8400-e29b-41d4-a716-446655440002',
      agentId: '550e8400-e29b-41d4-a716-446655440003',
      agentName: 'Builder',
      agentVersionId: '550e8400-e29b-41d4-a716-446655440004',
      agentVersionLabel: 'v1',
    },
  ],
  tokensIn: 10,
  tokensOut: 20,
  costUsd: 0.01,
  durationMs: 1000,
  createdAt: new Date(),
  updatedAt: new Date(),
};

describe('Task DTOs', () => {
  it('validates CreateTaskSchema', () => {
    const result = CreateTaskSchema.safeParse({
      type: TaskType.AGENCY,
      agencyId: '550e8400-e29b-41d4-a716-446655440000',
      input: 'do something',
    });
    expect(result.success).toBe(true);
  });

  it.each([TaskType.RAW, TaskType.COMMAND, TaskType.AGENCY])('validates CreateTaskSchema for %s tasks', (type) => {
    const result = CreateTaskSchema.safeParse({
      type,
      input: 'do something',
    });

    expect(result.success).toBe(true);
  });

  it.each([TaskType.RAW, TaskType.COMMAND, TaskType.AGENCY])('validates TaskResponseSchema for %s tasks', (type) => {
    const result = TaskResponseSchema.safeParse({
      ...taskResponse,
      type,
    });

    expect(result.success).toBe(true);
  });

  it('rejects unknown task types', () => {
    const result = CreateTaskSchema.safeParse({
      type: 'workflow',
      input: 'do something',
    });

    expect(result.success).toBe(false);
  });

  it('validates all task statuses', () => {
    expect(TaskStatusEnum.safeParse('pending').success).toBe(true);
    expect(TaskStatusEnum.safeParse('running').success).toBe(true);
    expect(TaskStatusEnum.safeParse('completed').success).toBe(true);
    expect(TaskStatusEnum.safeParse('failed').success).toBe(true);
    expect(TaskStatusEnum.safeParse('invalid').success).toBe(false);
  });

  it('accepts projectId when filtering tasks for a project workspace', () => {
    expect(QueryTasksInput.safeParse({ projectId: '550e8400-e29b-41d4-a716-446655440000' }).success).toBe(true);
  });

  it('accepts persisted final output in TaskSchema', () => {
    const result = TaskResponseSchema.safeParse(taskResponse);

    expect(result.success).toBe(true);
  });

  it('rejects unknown TaskResponseSchema fields', () => {
    const result = TaskResponseSchema.safeParse({
      ...taskResponse,
      agency: { id: '550e8400-e29b-41d4-a716-446655440000' },
    });

    expect(result.success).toBe(false);
  });

  it('rejects unknown step execution fields', () => {
    const result = TaskResponseSchema.safeParse({
      ...taskResponse,
      stepExecutions: [
        {
          ...taskResponse.stepExecutions[0],
          metadata: { leaked: true },
        },
      ],
    });

    expect(result.success).toBe(false);
  });

  it('rejects unknown step execution validation fields', () => {
    const result = TaskResponseSchema.safeParse({
      ...taskResponse,
      stepExecutions: [
        {
          ...taskResponse.stepExecutions[0],
          validation: {
            ...taskResponse.stepExecutions[0].validation,
            reviewer: 'qa',
          },
        },
      ],
    });

    expect(result.success).toBe(false);
  });

  it('rejects unknown agent version snapshot fields', () => {
    const result = TaskResponseSchema.safeParse({
      ...taskResponse,
      agentVersions: [
        {
          ...taskResponse.agentVersions[0],
          modelId: '550e8400-e29b-41d4-a716-446655440006',
        },
      ],
    });

    expect(result.success).toBe(false);
  });

  it('accepts tRPC infinite-query pagination fields for task comments', () => {
    const result = QueryTaskCommentsInput.safeParse({
      taskId: '550e8400-e29b-41d4-a716-446655440001',
      limit: 50,
      cursor: 'cursor-token',
      direction: 'forward',
    });

    expect(result.success).toBe(true);
    expect(result.data?.direction).toBe('forward');
  });

  it('strips unknown task comment query fields instead of rejecting them', () => {
    const result = QueryTaskCommentsInput.safeParse({
      taskId: '550e8400-e29b-41d4-a716-446655440001',
      limit: 50,
      unexpected: 'value',
    });

    expect(result.success).toBe(true);
    expect(result.data).toEqual({
      taskId: '550e8400-e29b-41d4-a716-446655440001',
      limit: 50,
    });
  });

  it('uses the public task response contract for delete responses', () => {
    expect(DeleteTaskResponseSchema.safeParse(null).success).toBe(true);
    expect(DeleteTaskResponseSchema.safeParse(taskResponse).success).toBe(true);
    expect(DeleteTaskResponseSchema.safeParse({ ...taskResponse, repositoryOnlyField: true }).success).toBe(false);
  });
});
