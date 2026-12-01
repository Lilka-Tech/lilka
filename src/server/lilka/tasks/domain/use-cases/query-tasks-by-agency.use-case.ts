import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { TaskEntity } from '../entities/task.entity';
import { TaskRepository } from '../repositories/task.repository';

@Injectable()
export class QueryTasksByAgencyUseCase {
  constructor(
    private readonly taskRepository: TaskRepository,
    @InjectPinoLogger(QueryTasksByAgencyUseCase.name)
    private readonly logger: PinoLogger,
  ) {}

  async metadata(agencyId: string, limit?: number) {
    return this.taskRepository.findMetadataByAgencyWorkspace(agencyId, limit);
  }

  async execute(agencyId: string, limit?: number): Promise<TaskEntity[]> {
    this.logger.debug(`input=${JSON.stringify({ agencyId, limit })}`);
    try {
      const ownedSample = await this.taskRepository.findByAgencyId(agencyId, 1);
      const projectId = ownedSample[0]?.projectId ?? null;
      const tasks = await this.taskRepository.findByAgencyWorkspace(agencyId, projectId, limit);
      this.logger.debug(`completed`);
      return tasks;
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}
