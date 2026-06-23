import { beforeEach, describe, expect, mock, test } from 'bun:test';
import { PinoLogger } from 'nestjs-pino';
import { CreateBoardTaskUseCase } from '@/server/lilka/board-tasks/domain/use-cases/create-board-task.use-case';
import { BoardTaskStatus } from '@/server/shared/enums/board/board-task-status.enum';

describe('CreateBoardTaskUseCase', () => {
  const mockCreate = mock();
  let useCase: CreateBoardTaskUseCase;

  beforeEach(() => {
    mockCreate.mockClear();
    const mockRepo = { create: mockCreate } as any;
    const mockLogger = { info: mock(), error: mock(), warn: mock(), debug: mock(), trace: mock() } as unknown as PinoLogger;
    useCase = new CreateBoardTaskUseCase(mockRepo, mockLogger);
  });

  test('should call repository.create with the provided data', async () => {
    const input = { projectId: 'proj-1', title: 'New task', description: 'desc' };
    const expected = { ...input, id: '1', status: BoardTaskStatus.PENDING, createdAt: new Date(), updatedAt: new Date() };
    mockCreate.mockResolvedValue(expected);

    const result = await useCase.execute(input);

    expect(mockCreate).toHaveBeenCalledWith(input);
    expect(result).toEqual(expected);
  });
});
