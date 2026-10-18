import { BadRequestException, Injectable, Optional } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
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
  ) {}

  async execute(data: UpdateTaskInput): Promise<TaskEntity | null> {
    if (Object.hasOwn(data, 'archivedAt')) throw new BadRequestException('Task archiving is no longer supported.');
    this.logger.debug(`input=${JSON.stringify({ id: data.id })}`);
    try {
      const task = await this.taskRepository.update(data);
      if (!task) {
        this.logger.warn(`error=Task ${data.id} not found for update`);
      } else {
        if (data.status === TaskStatus.COMPLETED) {
          if (task.projectId)
            this.fireEventTrigger
              ?.execute({
                type: TriggerType.TASK_COMPLETE,
                projectId: task.projectId,
                context: `Task ${task.id} completed.`,
                source: { taskId: task.id, agencyId: task.agencyId ?? undefined },
              })
              .catch(() => {});
          if (task.projectId && task.agencyId) {
            this.fireAgencyTaskCompleteTrigger
              ?.execute(task.projectId, task.agencyId, `Task ${task.id} from agency ${task.agencyId} completed.`, task.id)
              .catch(() => {});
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
