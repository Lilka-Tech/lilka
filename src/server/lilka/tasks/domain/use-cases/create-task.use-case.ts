import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { Repository } from 'typeorm';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { WorktreeService } from '@/server/lilka/projects/worktrees/domain/services/worktree.service';
import { TaskType } from '@/server/shared/enums/workflows/task-type.enum';
import { assertGenerationAllowed } from '@/server/shared/modules/ai/generation-execution-policy';
import { AgencyContract } from '../contracts/agency.contract';
import type { TaskEntity } from '../entities/task.entity';
import { TaskRepository } from '../repositories/task.repository';
import { CommandTaskValidationService } from '../services/command-task-validation.service';
import { StepPreparationService } from '../services/step-preparation.service';
import { TaskExecutionVenueService } from '../services/task-execution-venue.service';
import type { CreateTaskResult } from '../types/create-task.result';
import type { CreateTaskInput } from '../types/task.types';
import { ExecuteTaskUseCase } from './execute-task.use-case';
import { StartCloudAgencyTaskUseCase } from './start-cloud-agency-task.use-case';

function normalizeTaskTitle(title: string | null | undefined): string | null {
  const trimmed = typeof title === 'string' ? title.trim() : '';
  return trimmed.length > 0 ? trimmed : null;
}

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
    @InjectRepository(ProjectEntity) private readonly projects: Repository<ProjectEntity>,
    private readonly worktrees: WorktreeService,
    private readonly venueService: TaskExecutionVenueService,
    private readonly startCloudAgencyTaskUseCase: StartCloudAgencyTaskUseCase,
    private readonly commandTasks?: CommandTaskValidationService,
  ) {}

  async execute(data: CreateTaskInput): Promise<CreateTaskResult> {
    assertGenerationAllowed('queued_task_creation');
    this.logger.debug(`input=${JSON.stringify({ type: data.type })}`);
    try {
      if (data.type === TaskType.AGENCY && data.agencyId) {
        const agency = await this.agencyService.queryAgencyById(data.agencyId);
        if (!agency) throw new Error(`Line ${data.agencyId} not found`);
        const venue = this.venueService.resolve(data, { cloudEnabled: agency.cloudEnabled ?? true });
        if (venue === 'cloud') {
          const cloudTask = await this.startCloudAgencyTaskUseCase.execute(data);
          this.logger.debug(`completed cloudTaskId="${cloudTask.id}"`);
          return { task: null, cloudTask };
        }
        await this.assertAgencyHasExecutableSteps(data.agencyId);
      }

      const enriched = await this.enrichCreatePayload(data);
      if (enriched.type === TaskType.COMMAND) {
        if (!this.commandTasks) throw new Error('Command task validation is unavailable');
        await this.commandTasks.validate(enriched);
      }

      const workspaceRequest =
        enriched.workspace ??
        (enriched.useWorktree
          ? { mode: 'isolated' as const, baseBranches: enriched.worktreeBaseBranch ? { '*': enriched.worktreeBaseBranch } : undefined }
          : undefined);
      let provisionedSelection = enriched.workspaceSelection ?? null;
      const taskId = workspaceRequest && enriched.projectId ? randomUUID() : undefined;
      if (workspaceRequest && enriched.projectId && taskId) {
        provisionedSelection = await this.worktrees.resolveRequest({
          projectId: enriched.projectId,
          ownerKind: 'task',
          ownerId: taskId,
          request: workspaceRequest,
          fallback: enriched.workspaceSelection,
        });
      }
      const payload: CreateTaskInput = {
        ...enriched,
        title: normalizeTaskTitle(enriched.title),
        ...(taskId ? { id: taskId } : {}),
        workspaceSelection: provisionedSelection,
        startStepId: enriched.startStepId ?? enriched.stepId,
      };

      let task: TaskEntity | null;
      try {
        task = await this.taskRepository.create(payload);
      } catch (error) {
        if (taskId && workspaceRequest?.mode === 'isolated' && provisionedSelection) await this.worktrees.removeManagedSelection(provisionedSelection);
        throw error;
      }
      if (!task) {
        if (taskId && workspaceRequest?.mode === 'isolated' && provisionedSelection) await this.worktrees.removeManagedSelection(provisionedSelection);
        this.logger.warn(`error=Failed to create task`);
        this.logger.debug(`completed`);
        return { task, cloudTask: null };
      }
      if (!task.dependsOnTaskId && data.autoStart !== false) {
        this.executeTaskUseCase.execute(task.id).catch((err) => {
          const stack = err instanceof Error ? err.stack || err.message : String(err);
          this.logger.error(`Execution error for task ${task.id}: ${stack}`, err);
        });
      }
      this.logger.debug(`completed`);
      return { task, cloudTask: null };
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }

  private async assertAgencyHasExecutableSteps(agencyId: string): Promise<void> {
    const agency = await this.agencyService.queryAgencyById(agencyId);
    if (!agency) {
      throw new Error(`Line ${agencyId} not found`);
    }

    const rootSteps = this.stepPrep.rootExecutableSteps(this.stepPrep.prepareExecutableSteps(agency.steps ?? []));
    if (rootSteps.length === 0) {
      throw new Error(`Line "${agency.name}" has no executable stations. Assign agents, sub-lines, or parallel branches before creating tasks.`);
    }
  }

  private async enrichCreatePayload(data: CreateTaskInput): Promise<CreateTaskInput> {
    const next: CreateTaskInput = { ...data };
    if (data.conversationId) next.context = { ...(next.context ?? {}), originConversationId: data.conversationId };
    const parentTaskId = data.spawnedByTaskId ?? data.dependsOnTaskId;
    const parentTask = parentTaskId ? await this.taskRepository.findById(parentTaskId) : null;
    if (!next.context?.originConversationId && parentTask?.context?.originConversationId)
      next.context = { ...(next.context ?? {}), originConversationId: parentTask.context.originConversationId };
    if (!next.context?.originAgentId && parentTask?.context?.originAgentId)
      next.context = { ...(next.context ?? {}), originAgentId: parentTask.context.originAgentId };
    if (!next.context?.originModelId && parentTask?.context?.originModelId)
      next.context = { ...(next.context ?? {}), originModelId: parentTask.context.originModelId };
    if (!next.projectId && parentTask?.projectId) next.projectId = parentTask.projectId;
    if (!next.workspaceSelection && parentTask?.workspaceSelection) next.workspaceSelection = parentTask.workspaceSelection;
    if (!next.workspaceSelection && next.projectId && !next.workspace) next.workspaceSelection = await this.worktrees.currentSelection(next.projectId);
    const project = next.projectId ? await this.projects.findOne({ where: { id: next.projectId } }) : null;
    if (project?.localFolderPath && !next.context?.currentPath) {
      next.context = { ...(next.context ?? {}), currentPath: project?.localFolderPath ?? undefined };
    }
    if (parentTask?.context?.currentPath && !next.context?.currentPath) {
      next.context = { ...(next.context ?? {}), currentPath: parentTask.context.currentPath };
    }

    return next;
  }
}
