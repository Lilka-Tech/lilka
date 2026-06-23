import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';

import { BoardTaskStatus } from '@/server/shared/enums/board/board-task-status.enum';

import { BoardTaskRepository } from '../repositories/board-task.repository';

const VALID_TRANSITIONS: Record<BoardTaskStatus, BoardTaskStatus[]> = {
  [BoardTaskStatus.PENDING]: [BoardTaskStatus.AWAITING_VALIDATION, BoardTaskStatus.DONE],
  [BoardTaskStatus.AWAITING_VALIDATION]: [BoardTaskStatus.DONE],
  [BoardTaskStatus.DONE]: [],
};

@Injectable()
export class UpdateBoardTaskStatusUseCase {
  constructor(
    private readonly boardTaskRepository: BoardTaskRepository,
    @InjectPinoLogger(UpdateBoardTaskStatusUseCase.name) readonly _logger: PinoLogger,
  ) {}

  async execute(id: string, status: BoardTaskStatus): Promise<void> {
    const task = await this.boardTaskRepository.findById(id);
    if (!task) throw new NotFoundException('Board task not found');

    if (!VALID_TRANSITIONS[task.status].includes(status)) {
      throw new BadRequestException(`Invalid transition from "${task.status}" to "${status}"`);
    }

    await this.boardTaskRepository.updateStatus(id, status);
  }
}
