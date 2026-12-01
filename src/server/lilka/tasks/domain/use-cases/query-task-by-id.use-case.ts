import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { TaskEntity } from '../entities/task.entity';
import { TaskRepository } from '../repositories/task.repository';

@Injectable()
export class QueryTaskByIdUseCase {
  constructor(
    private readonly taskRepository: TaskRepository,
    @InjectPinoLogger(QueryTaskByIdUseCase.name)
    private readonly logger: PinoLogger,
  ) {}

  async metadata(id: string) {
    return this.taskRepository.findMetadataById(id);
  }
  async fieldRange(id: string, field: string, offset?: number, limitBytes?: number) {
    return this.taskRepository.getStoredFieldRange(id, field, offset, limitBytes);
  }
  async execute(id: string): Promise<TaskEntity | null> {
    this.logger.debug(`input=${JSON.stringify({ id })}`);
    try {
      const task = await this.taskRepository.findById(id);
      if (!task) {
        this.logger.warn(`error=Task ${id} not found`);
      }
      this.logger.debug(`completed`);
      return task;
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}
