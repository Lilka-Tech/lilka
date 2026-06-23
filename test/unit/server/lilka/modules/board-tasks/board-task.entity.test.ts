import { describe, expect, test } from 'bun:test';
import { BoardTaskEntity } from '@/server/lilka/board-tasks/domain/entities/board-task.entity';
import { BoardTaskStatus } from '@/server/shared/enums/board/board-task-status.enum';

describe('BoardTaskEntity', () => {
  test('should instantiate with all required fields', () => {
    const entity = Object.assign(new BoardTaskEntity(), {
      id: 'abc-123',
      projectId: 'proj-1',
      title: 'Test task',
      description: null,
      status: BoardTaskStatus.PENDING,
      suggestedAgencyId: null,
      executionTaskId: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    expect(entity.id).toBe('abc-123');
    expect(entity.projectId).toBe('proj-1');
    expect(entity.title).toBe('Test task');
    expect(entity.status).toBe(BoardTaskStatus.PENDING);
    expect(entity.description).toBeNull();
    expect(entity.suggestedAgencyId).toBeNull();
    expect(entity.executionTaskId).toBeNull();
  });
});
