import { beforeEach, describe, expect, mock, test } from 'bun:test';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { UpdateBoardTaskStatusUseCase } from '@/server/lilka/board-tasks/domain/use-cases/update-board-task-status.use-case';
import { BoardTaskStatus } from '@/server/shared/enums/board/board-task-status.enum';

describe('UpdateBoardTaskStatusUseCase', () => {
  const mockFindById = mock();
  const mockUpdateStatus = mock();
  let useCase: UpdateBoardTaskStatusUseCase;

  beforeEach(() => {
    mockFindById.mockClear();
    mockUpdateStatus.mockClear();
    const mockRepo = { findById: mockFindById, updateStatus: mockUpdateStatus } as any;
    const mockLogger = { info: mock(), error: mock(), warn: mock(), debug: mock(), trace: mock() } as unknown as PinoLogger;
    useCase = new UpdateBoardTaskStatusUseCase(mockRepo, mockLogger);
  });

  test('should throw NotFoundException when task does not exist', async () => {
    mockFindById.mockResolvedValue(null);

    expect(useCase.execute('id-1', BoardTaskStatus.DONE)).rejects.toBeInstanceOf(NotFoundException);
  });

  test('should throw BadRequestException for invalid transition', async () => {
    mockFindById.mockResolvedValue({ id: 'id-1', status: BoardTaskStatus.DONE });

    expect(useCase.execute('id-1', BoardTaskStatus.PENDING)).rejects.toBeInstanceOf(BadRequestException);
  });

  test('should update status for valid transition', async () => {
    mockFindById.mockResolvedValue({ id: 'id-1', status: BoardTaskStatus.PENDING });
    mockUpdateStatus.mockResolvedValue(undefined);

    await useCase.execute('id-1', BoardTaskStatus.DONE);

    expect(mockUpdateStatus).toHaveBeenCalledWith('id-1', BoardTaskStatus.DONE);
  });
});
