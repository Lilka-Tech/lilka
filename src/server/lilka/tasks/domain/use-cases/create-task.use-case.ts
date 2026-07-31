import { Injectable, Optional } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { WorkspaceStrategy } from '@/server/lilka/workspace-lineages/domain/enums/workspace-lineage.enum';
import { WorkspaceLineageService } from '@/server/lilka/workspace-lineages/domain/services/workspace-lineage.service';
import { TaskStatus } from '@/server/shared/enums/workflows/task-status.enum';
import { TaskType } from '@/server/shared/enums/workflows/task-type.enum';
import { AgencyContract } from '../contracts/agency.contract';
import type { TaskEntity } from '../entities/task.entity';
import { TaskRepository } from '../repositories/task.repository';
import { StepPreparationService } from '../services/step-preparation.service';
import type { CreateTaskInput } from '../types/task.types';
import { ExecuteTaskUseCase } from './execute-task.use-case';

/**
 * Creates a task and (unless gated by a dependency) kicks execution off.
 *
 * `userProfileId` is accepted via the input payload, not resolved inside —
 * the caller is responsible for scoping. Conversations' TaskOrchestrator
 * adapter supplies it; direct tRPC `createTask` mutations leave it null
 * (QueryPlanQuotaUseCase falls back to null-owner rows). Avoids a circular
 * dependency with UserProfileModule (which imports TasksModule to read
 * usage aggregates).
 */
@Injectable()
export class CreateTaskUseCase {
  constructor(
    private readonly taskRepository: TaskRepository,
    private readonly executeTaskUseCase: ExecuteTaskUseCase,
    private readonly agencyService: AgencyContract,
    private readonly stepPrep: StepPreparationService,
    @InjectPinoLogger(CreateTaskUseCase.name)
    private readonly logger: PinoLogger,
    @Optional() private readonly workspaceLineages?: WorkspaceLineageService,
  ) {}

  async execute(data: CreateTaskInput): Promise<TaskEntity | null> {
    this.logger.info(`input=${JSON.stringify({ type: data.type })}`);
    try {
      if (data.type === TaskType.AGENCY && data.agencyId) {
        await this.assertAgencyHasExecutableSteps(data.agencyId);
      }

      const enriched = await this.enrichCreatePayload(data);

      const payload: CreateTaskInput = {
        ...enriched,
        startStepId: enriched.startStepId ?? enriched.stepId,
      };

      let task = await this.taskRepository.create(payload);
      if (!task) {
        this.logger.warn(`error=Failed to create task`);
        this.logger.info(`completed`);
        return task;
      }
      if (task.useWorktree && this.workspaceLineages) {
        task = await this.workspaceLineages.initializeTask(task, payload.workspaceStrategy);
      }

      if (!task.dependsOnTaskId && data.autoStart !== false) {
        this.executeTaskUseCase.execute(task.id).catch((err) => {
          const stack = err instanceof Error ? err.stack || err.message : String(err);
          this.logger.error(`Execution error for task ${task.id}: ${stack}`, err);
        });
      }
      this.logger.info(`completed`);
      return task;
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }

  private async assertAgencyHasExecutableSteps(agencyId: string): Promise<void> {
    const agency = await this.agencyService.queryAgencyById(agencyId);
    if (!agency) {
      throw new Error(`Agency ${agencyId} not found`);
    }

    const rootSteps = this.stepPrep.rootExecutableSteps(this.stepPrep.prepareExecutableSteps(agency.steps ?? []));
    if (rootSteps.length === 0) {
      throw new Error(`Agency "${agency.name}" has no executable steps. Assign agents, sub-agencies, or parallel branches before creating tasks.`);
    }
  }

  private async enrichCreatePayload(data: CreateTaskInput): Promise<CreateTaskInput> {
    const next: CreateTaskInput = { ...data };
    const parentTaskId = data.spawnedByTaskId ?? data.dependsOnTaskId;
    const parentTask = parentTaskId ? await this.taskRepository.findById(parentTaskId) : null;
    if (!next.projectId && parentTask?.projectId) next.projectId = parentTask.projectId;
    const shouldUseWorktree = data.useWorktree ?? parentTask?.useWorktree ?? false;
    if (shouldUseWorktree) {
      next.useWorktree = true;
      next.workspaceStrategy = data.workspaceStrategy ?? (parentTask ? WorkspaceStrategy.INHERIT : WorkspaceStrategy.NEW);
      if (parentTask) {
        next.worktreeBaseBranch = next.worktreeBaseBranch ?? parentTask.worktreeBaseBranch ?? undefined;
        next.worktreeCompletionAction = next.worktreeCompletionAction ?? parentTask.worktreeCompletionAction ?? 'none';
        if (!next.context?.currentPath && parentTask.context?.currentPath) {
          next.context = { ...(next.context ?? {}), currentPath: parentTask.context.currentPath };
        }
      }
      if (
        parentTask &&
        next.workspaceStrategy !== WorkspaceStrategy.NEW &&
        !next.dependsOnTaskId &&
        (parentTask.status === TaskStatus.PENDING || parentTask.status === TaskStatus.RUNNING)
      ) {
        next.dependsOnTaskId = parentTask.id;
      }
    }

    if (data.type !== TaskType.AGENCY || !data.agencyId || !data.useWorktree) return next;

    const siblings = await this.taskRepository.findByAgencyId(data.agencyId);
    const worktreeTemplate =
      (data.dependsOnTaskId ? siblings.find((task) => task.id === data.dependsOnTaskId) : undefined) ??
      siblings.find((task) => task.useWorktree && task.context?.currentPath);

    if (worktreeTemplate) {
      next.worktreeBaseBranch = next.worktreeBaseBranch ?? worktreeTemplate.worktreeBaseBranch ?? undefined;
      next.worktreeCompletionAction = next.worktreeCompletionAction ?? worktreeTemplate.worktreeCompletionAction ?? 'none';
      if (!next.context?.currentPath && worktreeTemplate.context?.currentPath) {
        next.context = { ...(next.context ?? {}), currentPath: worktreeTemplate.context.currentPath };
      }
    }

    return next;
  }
}
