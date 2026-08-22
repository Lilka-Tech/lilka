import { Injectable, Optional } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { ProjectMemoryExtractionCoordinatorService } from '@/server/lilka/memories/domain/services/project-memory-extraction-coordinator.service';
import { FireAgencyTaskCompleteTriggerUseCase } from '@/server/lilka/triggers/domain/use-cases/fire-agency-task-complete-trigger.use-case';
import { FireEventTriggerUseCase } from '@/server/lilka/triggers/domain/use-cases/fire-event-trigger.use-case';
import { TaskStatus } from '@/server/shared/enums/workflows/task-status.enum';
import { TriggerType } from '@/server/shared/enums/workflows/trigger-type.enum';
import type { TaskEntity } from '../entities/task.entity';
import { TaskRepository } from '../repositories/task.repository';
import type { UpdateTaskInput } from '../types/task.types';

@Injectable()
export class UpdateTaskUseCase {
  constructor(
    private readonly taskRepository: TaskRepository,
    @InjectPinoLogger(UpdateTaskUseCase.name)
    private readonly logger: PinoLogger,
    @Optional() private readonly fireEventTrigger?: FireEventTriggerUseCase,
    @Optional() private readonly fireAgencyTaskCompleteTrigger?: FireAgencyTaskCompleteTriggerUseCase,
    @Optional() private readonly moduleRef?: ModuleRef,
  ) {}

  async execute(data: UpdateTaskInput): Promise<TaskEntity | null> {
    this.logger.debug(`input=${JSON.stringify({ id: data.id })}`);
    try {
      const task = await this.taskRepository.update(data);
      if (!task) {
        this.logger.warn(`error=Task ${data.id} not found for update`);
      } else {
        if (data.status === TaskStatus.COMPLETED) {
          if (task.projectId)
            this.fireEventTrigger
              ?.execute({ type: TriggerType.TASK_COMPLETE, projectId: task.projectId, context: `Task ${task.id} completed.` })
              .catch(() => {});
          if (task.projectId && task.agencyId) {
            this.fireAgencyTaskCompleteTrigger
              ?.execute(task.projectId, task.agencyId, `Task ${task.id} from agency ${task.agencyId} completed.`)
              .catch(() => {});
          }
          try {
            const coordinator = this.moduleRef?.get(ProjectMemoryExtractionCoordinatorService, { strict: false });
            void coordinator?.scheduleLinkedTask(task.id).catch(() => {});
          } catch {
            // Memory extraction is best-effort and must not block task completion.
          }
        }
      }
      this.logger.debug(`completed`);
      return task;
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}
