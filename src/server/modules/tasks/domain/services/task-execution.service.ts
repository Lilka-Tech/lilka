import { Injectable, Logger } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { AgencyService } from '@/server/modules/agencies/domain/services/agency.service';
import { ModelService } from '@/server/modules/models/domain/services/model.service';
import { TaskEntity } from '../entities/task.entity';
import { TaskRepository } from '../repositories/task.repository';
import { TaskStreamService } from './task-stream.service';

@Injectable()
export class TaskExecutionService {
  private readonly logger = new Logger(TaskExecutionService.name);

  constructor(
    private readonly repo: TaskRepository,
    private readonly agencyService: AgencyService,
    private readonly eventEmitter: EventEmitter2,
    private readonly stream: TaskStreamService,
    private readonly modelService: ModelService,
  ) {}

  async execute(taskId: string) {
    const task = await this.repo.findById(taskId);
    if (!task || task.status !== 'pending') return;

    await this.updateStatus(task, 'running');

    try {
      await this.run(task);

      await this.updateStatus(task, 'completed');

      this.eventEmitter.emit('task.completed', {
        taskId: task.id,
        agencyId: task.agency.id,
      });
    } catch (err) {
      await this.updateStatus(task, 'failed');

      this.eventEmitter.emit('task.failed', {
        taskId: task.id,
        error: String(err),
      });

      this.logger.error(`Task ${task.id} failed`, err as Error);
    }
  }

  private async run(task: TaskEntity) {
    const stream = this.agencyService.executeAgency(
      { agencyId: task.agency.id, input: task.input },
      { taskId: task.id },
    );

    for await (const chunk of stream) {
      if (typeof chunk === 'object' && chunk && 'type' in chunk && chunk.type === 'agent-usage') {
        const usageEvent = chunk as any;

        task.promptTokens = (task.promptTokens || 0) + (usageEvent.promptTokens || 0);
        task.completionTokens = (task.completionTokens || 0) + (usageEvent.completionTokens || 0);
        task.totalTokens = (task.totalTokens || 0) + (usageEvent.totalTokens || 0);

        if (usageEvent.modelId) {
          const model = await this.modelService.queryModelById(usageEvent.modelId);
          if (model) {
            const inputCost = (usageEvent.promptTokens || 0) * (model.inputPricePerToken || 0);
            const outputCost =
              (usageEvent.completionTokens || 0) * (model.outputPricePerToken || 0);
            task.totalCost = Number(task.totalCost || 0) + inputCost + outputCost;
          }
        }

        await this.repo.save(task);
        this.stream.publish(task);
      }
    }
  }

  async updateStatus(task: TaskEntity, status: TaskEntity['status']) {
    task.status = status;
    await this.repo.save(task);

    this.eventEmitter.emit('task.updated', task);
    this.stream.publish(task);
  }

  executeSafely(taskId: string) {
    this.execute(taskId).catch((err) => {
      this.logger.error(`Execution error for task ${taskId}`, err);
    });
  }

  runIndependent(tasks: TaskEntity[]) {
    tasks
      .filter((t) => !t.dependsOnTaskId)
      .forEach((t) => {
        this.executeSafely(t.id);
      });
  }
}
