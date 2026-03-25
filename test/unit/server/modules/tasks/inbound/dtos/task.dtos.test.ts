import { describe, expect, it } from 'bun:test';
import { CreateTaskSchema, TaskStatusEnum } from '@/server/modules/tasks/inbound/dtos/task.dtos';

describe('Task DTOs', () => {
  it('validates CreateTaskSchema', () => {
    const result = CreateTaskSchema.safeParse({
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
});
