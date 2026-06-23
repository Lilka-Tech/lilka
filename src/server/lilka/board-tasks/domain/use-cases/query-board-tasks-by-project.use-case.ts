import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';

import { BoardTaskEntity } from '../entities/board-task.entity';
import { BoardTaskRepository } from '../repositories/board-task.repository';

@Injectable()
export class QueryBoardTasksByProjectUseCase {
  constructor(
    private readonly boardTaskRepository: BoardTaskRepository,
    @InjectPinoLogger(QueryBoardTasksByProjectUseCase.name) readonly _logger: PinoLogger,
  ) {}

  async execute(projectId: string): Promise<BoardTaskEntity[]> {
    return this.boardTaskRepository.findByProjectId(projectId);
  }
}
