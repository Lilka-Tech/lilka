import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';

import { BoardTaskEntity } from '../entities/board-task.entity';
import { BoardTaskRepository } from '../repositories/board-task.repository';

@Injectable()
export class CreateBoardTaskUseCase {
  constructor(
    private readonly boardTaskRepository: BoardTaskRepository,
    @InjectPinoLogger(CreateBoardTaskUseCase.name) readonly _logger: PinoLogger,
  ) {}

  async execute(data: { projectId: string; title: string; description?: string | null; suggestedAgencyId?: string | null }): Promise<BoardTaskEntity> {
    return this.boardTaskRepository.create(data);
  }
}
