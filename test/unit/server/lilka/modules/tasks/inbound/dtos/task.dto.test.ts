import { describe, expect, it } from 'bun:test';
import { CreateTaskSchema, TaskStatusEnum } from '@/server/lilka/tasks/inbound/dtos/task.dto';
import { TaskResponseDto } from '@/server/lilka/tasks/inbound/response-dtos/task.response-dto';

describe('Task DTOs', () => {
  it('validates CreateTaskSchema', () => {
    const result = CreateTaskSchema.safeParse({
      type: 'agency',
      agencyId: '550e8400-e29b-41d4-a716-446655440000',
      input: 'do something',
    });
    expect(result.success).toBe(true);
  });

  it('validates all task statuses', () => {
    expect(TaskStatusEnum.safeParse('pending').success).toBe(true);
    expect(TaskStatusEnum.safeParse('running').success).toBe(true);
    expect(TaskStatusEnum.safeParse('completed').success).toBe(true);
    expect(TaskStatusEnum.safeParse('failed').success).toBe(true);
    expect(TaskStatusEnum.safeParse('invalid').success).toBe(false);
  });

  it('accepts persisted final output in TaskSchema', () => {
    const result = TaskResponseDto.TaskResponse.safeParse({
      id: '550e8400-e29b-41d4-a716-446655440001',
      type: 'agency',
      agencyId: '550e8400-e29b-41d4-a716-446655440000',
      input: 'do something',
      status: 'completed',
      createdAt: new Date(),
      output: 'final answer',
      completedStepIds: ['550e8400-e29b-41d4-a716-446655440002'],
    });

    expect(result.success).toBe(true);
  });
});
