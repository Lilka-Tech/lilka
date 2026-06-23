import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { CreateTaskUseCase } from '@/server/lilka/tasks/domain/use-cases/create-task.use-case';
import { ExecuteTaskUseCase } from '@/server/lilka/tasks/domain/use-cases/execute-task.use-case';
import { TaskType } from '@/server/shared/enums/workflows/task-type.enum';

import { BoardTaskRepository } from '../repositories/board-task.repository';

@Injectable()
export class DispatchBoardTaskUseCase {
  constructor(
    private readonly boardTaskRepository: BoardTaskRepository,
    private readonly createTaskUseCase: CreateTaskUseCase,
    private readonly executeTaskUseCase: ExecuteTaskUseCase,
    @InjectPinoLogger(DispatchBoardTaskUseCase.name) readonly _logger: PinoLogger,
  ) {}

  async execute(boardTaskId: string, agencyId: string): Promise<{ taskId: string }> {
    const boardTask = await this.boardTaskRepository.findById(boardTaskId);
    if (!boardTask) throw new NotFoundException('Board task not found');

    const task = await this.createTaskUseCase.execute({
      type: TaskType.AGENCY,
      agencyId,
      input: `Board task: ${boardTask.title}\n\n${boardTask.description ?? ''}`.trim(),
    });

    if (!task) throw new NotFoundException('Failed to create task');

    await this.boardTaskRepository.update(boardTaskId, { executionTaskId: task.id });

    void this.executeTaskUseCase.execute(task.id);

    return { taskId: task.id };
  }
}
