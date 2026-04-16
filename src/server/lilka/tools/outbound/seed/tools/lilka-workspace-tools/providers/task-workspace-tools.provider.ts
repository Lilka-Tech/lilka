import { Injectable } from '@nestjs/common';
import { TaskRepository } from '@/server/lilka/tasks/domain/repositories/task.repository';
import { TaskExecutionService } from '@/server/lilka/tasks/domain/services/task-execution.service';
import { ToolRegistryAdapter as ToolRegistry } from '../../../../adapters/tool-registry.adapter';
import { BaseWorkspaceTools } from '../workspace-tools.base';
import { mapTaskSummary } from '../workspace-tools.mappers';

@Injectable()
export class TaskWorkspaceTools extends BaseWorkspaceTools {
  constructor(
    protected readonly toolRegistry: ToolRegistry,
    private readonly taskRepository: TaskRepository,
    private readonly taskExecutionService: TaskExecutionService,
  ) {
    super(toolRegistry);
  }

  registerAll(): void {
    this.register('list_tasks', async () => {
      const tasks = await this.taskRepository.findAll();
      return tasks.map(mapTaskSummary);
    });

    this.register('get_task', async ({ id }: { id: string }) => {
      const task = await this.taskRepository.findById(id);
      if (!task) return { error: `Task ${id} not found` };
      return {
        id: task.id,
        type: task.type,
        status: task.status,
        agencyId: task.agencyId ?? null,
        input: task.input ?? null,
        output: task.output ?? null,
        createdAt: task.createdAt,
        updatedAt: task.updatedAt,
      };
    });

    this.register(
      'create_task',
      async ({
        type,
        agencyId,
        commandId,
        input,
      }: {
        type: string;
        agencyId?: string;
        commandId?: string;
        input?: string;
      }) => {
        const task = await this.taskRepository.create({
          type: type as any,
          agencyId,
          commandId,
          input,
        });
        return {
          success: true,
          entity: 'task',
          action: 'created',
          id: task?.id,
          status: task?.status,
          navigateTo: { panel: 'TASKS_DASHBOARD' },
        };
      },
    );

    this.register('execute_task', async ({ taskId }: { taskId: string }) => {
      const task = await this.taskRepository.findById(taskId);
      if (!task) return { error: `Task ${taskId} not found` };
      if (task.status !== 'pending')
        return { error: `Task ${taskId} is not pending (status: ${task.status})` };
      this.taskExecutionService.executeSafely(taskId);
      return { success: true, entity: 'task', action: 'executing', id: taskId, status: 'running' };
    });

    this.register('list_tasks_by_agency', async ({ agencyId }: { agencyId: string }) => {
      const tasks = await this.taskRepository.findByAgencyId(agencyId);
      return tasks.map(mapTaskSummary);
    });

    this.register('list_tasks_by_status', async ({ status }: { status: string }) => {
      const tasks = await this.taskRepository.findByStatus(status as any);
      return tasks.map(mapTaskSummary);
    });
  }
}
