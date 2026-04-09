import { describe, expect, it } from 'bun:test';
import { TaskEntity } from '@/server/modules/lilka/tasks/domain/entities/task.entity';

describe('TaskEntity', () => {
  it('can be instantiated', () => {
    const entity = new TaskEntity();
    expect(entity).toBeInstanceOf(TaskEntity);
  });
});
