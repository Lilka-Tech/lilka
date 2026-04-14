import { Injectable } from '@nestjs/common';
import { ToolRegistry } from '@server/lilka/tools/outbound/ports/tool.registry';
import { TaskRepository } from '@/server/lilka/tasks/domain/repositories/task.repository';
import { TaskExecutionService } from '@/server/lilka/tasks/domain/services/task-execution.service';
import { BaseWorkspaceTools } from '../workspace-tools.base';
import { WorkspaceToolsMappers } from '../workspace-tools.mappers';
import { WorkspaceToolResultHelper } from './workspace-tool-result.helper';

@Injectable()
export class TaskWorkspaceTools extends BaseWorkspaceTools {
  constructor(
    protected readonly toolRegistry: ToolRegistry,
    private readonly taskRepository: TaskRepository,
    private readonly taskExecutionService: TaskExecutionService,
    private readonly workspaceMappers: WorkspaceToolsMappers,
    private readonly resultHelper: WorkspaceToolResultHelper,
  ) {
    super(toolRegistry);
  }

  registerAll(): void {
    this.register('list_tasks', async () => {
      const tasks = await this.taskRepository.findAll();
      return tasks.map((task) => this.workspaceMappers.mapTaskSummary(task));
    });

    this.register('get_task', async ({ id }: { id: string }) => {
      const task = await this.taskRepository.findById(id);
      if (!task) return { error: `Task ${id} não encontrada` };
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
        return this.resultHelper.build('task', 'created', {
          id: task?.id,
          navigateTo: { panel: 'TASKS_DASHBOARD' },
          extra: { status: task?.status },
        });
      },
    );

    this.register('execute_task', async ({ taskId }: { taskId: string }) => {
      const task = await this.taskRepository.findById(taskId);
      if (!task) return { error: `Task ${taskId} não encontrada` };
      if (task.status !== 'pending')
        return { error: `Task ${taskId} não está pendente (status: ${task.status})` };
      this.taskExecutionService.executeSafely(taskId);
      return this.resultHelper.build('task', 'executing', {
        id: taskId,
        extra: { status: 'running' },
      });
    });

    this.register('list_tasks_by_agency', async ({ agencyId }: { agencyId: string }) => {
      const tasks = await this.taskRepository.findByAgencyId(agencyId);
      return tasks.map((task) => this.workspaceMappers.mapTaskSummary(task));
    });

    this.register('list_tasks_by_status', async ({ status }: { status: string }) => {
      const tasks = await this.taskRepository.findByStatus(status as any);
      return tasks.map((task) => this.workspaceMappers.mapTaskSummary(task));
    });
  }
}
