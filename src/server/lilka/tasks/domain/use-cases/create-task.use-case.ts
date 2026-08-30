import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { Repository } from 'typeorm';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { WorktreeService } from '@/server/lilka/worktrees/domain/services/worktree.service';
import { TaskType } from '@/server/shared/enums/workflows/task-type.enum';
import { type GitWorkspaceInspection, GitWorkspaceKind, inspectGitWorkspace, isHomeProjectPath } from '@/server/shared/helpers/git-workspace.helper';
import { AgencyContract } from '../contracts/agency.contract';
import type { TaskEntity } from '../entities/task.entity';
import { WorkspaceStrategy } from '../enums/workspace-strategy.enum';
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
    @InjectRepository(ProjectEntity) private readonly projects: Repository<ProjectEntity>,
    private readonly worktrees: WorktreeService,
  ) {}

  async execute(data: CreateTaskInput): Promise<TaskEntity | null> {
    this.logger.debug(`input=${JSON.stringify({ type: data.type })}`);
    try {
      if (data.type === TaskType.AGENCY && data.agencyId) {
        await this.assertAgencyHasExecutableSteps(data.agencyId);
      }

      const enriched = await this.enrichCreatePayload(data);

      let provisionedSelection = enriched.workspaceSelection ?? null;
      const taskId = enriched.newWorktreeBaseBranches ? randomUUID() : undefined;
      if (enriched.newWorktreeBaseBranches && enriched.projectId && taskId) {
        provisionedSelection = await this.worktrees.createManagedSelection({
          projectId: enriched.projectId,
          ownerKind: 'task',
          ownerId: taskId,
          baseBranches: enriched.newWorktreeBaseBranches,
          fallback: enriched.workspaceSelection,
        });
      }
      const payload: CreateTaskInput = {
        ...enriched,
        ...(taskId ? { id: taskId } : {}),
        workspaceSelection: provisionedSelection,
        startStepId: enriched.startStepId ?? enriched.stepId,
      };

      let task: TaskEntity | null;
      try {
        task = await this.taskRepository.create(payload);
      } catch (error) {
        if (taskId && provisionedSelection) await this.worktrees.removeManagedSelection(provisionedSelection);
        throw error;
      }
      if (!task) {
        if (taskId && provisionedSelection) await this.worktrees.removeManagedSelection(provisionedSelection);
        this.logger.warn(`error=Failed to create task`);
        this.logger.debug(`completed`);
        return task;
      }
      if (!task.dependsOnTaskId && data.autoStart !== false) {
        this.executeTaskUseCase.execute(task.id).catch((err) => {
          const stack = err instanceof Error ? err.stack || err.message : String(err);
          this.logger.error(`Execution error for task ${task.id}: ${stack}`, err);
        });
      }
      this.logger.debug(`completed`);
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
    if (!next.workspaceSelection && parentTask?.workspaceSelection) next.workspaceSelection = parentTask.workspaceSelection;
    if (!next.workspaceSelection && next.projectId && !next.newWorktreeBaseBranches)
      next.workspaceSelection = await this.worktrees.defaultSelection(next.projectId);
    const project = next.projectId ? await this.projects.findOne({ where: { id: next.projectId } }) : null;
    const projectIsHome = isHomeProjectPath(project?.localFolderPath);
    const projectHasLocalWorkspace = Boolean(project?.localFolderPath && !projectIsHome);
    let projectWorkspace: GitWorkspaceInspection | null = null;
    if (projectHasLocalWorkspace && project?.localFolderPath) {
      try {
        projectWorkspace = await inspectGitWorkspace(project.localFolderPath, { fresh: true });
      } catch {
        // Preserve legacy behavior for temporarily unavailable paths. Execution
        // will still report the authoritative filesystem/Git failure.
      }
    }
    const projectSupportsWorktree =
      (projectWorkspace?.kind === GitWorkspaceKind.SingleRepository && projectWorkspace.repositories[0] === projectWorkspace.root) ||
      projectWorkspace?.kind === GitWorkspaceKind.RepositoryContainer;
    if (projectHasLocalWorkspace && !next.context?.currentPath) {
      next.context = { ...(next.context ?? {}), currentPath: project?.localFolderPath ?? undefined };
    }
    // Isolation is a server-owned project policy. Legacy persisted tasks may
    // still carry false, but new tasks in non-default projects always opt in.
    const shouldUseWorktree =
      !projectIsHome && (projectSupportsWorktree || (!projectWorkspace && projectHasLocalWorkspace) || parentTask?.useWorktree || data.useWorktree === true);
    if (shouldUseWorktree) {
      next.useWorktree = true;
      next.workspaceStrategy = next.workspaceStrategy ?? data.workspaceStrategy ?? (parentTask ? WorkspaceStrategy.INHERIT : WorkspaceStrategy.NEW);
      if (parentTask) {
        next.workspaceStrategy = WorkspaceStrategy.INHERIT;
        next.worktreeBaseBranch = next.worktreeBaseBranch ?? parentTask.worktreeBaseBranch ?? undefined;
        if (!next.context?.currentPath && parentTask.context?.currentPath) {
          next.context = { ...(next.context ?? {}), currentPath: parentTask.context.currentPath };
        }
      }
    } else if (projectIsHome) {
      next.useWorktree = false;
    }

    if (data.type !== TaskType.AGENCY || !data.agencyId || !data.useWorktree) return next;

    const siblings = await this.taskRepository.findByAgencyId(data.agencyId);
    const worktreeTemplate =
      (data.dependsOnTaskId ? siblings.find((task) => task.id === data.dependsOnTaskId) : undefined) ??
      siblings.find((task) => task.useWorktree && task.context?.currentPath);

    if (worktreeTemplate) {
      next.worktreeBaseBranch = next.worktreeBaseBranch ?? worktreeTemplate.worktreeBaseBranch ?? undefined;
      if (!next.context?.currentPath && worktreeTemplate.context?.currentPath) {
        next.context = { ...(next.context ?? {}), currentPath: worktreeTemplate.context.currentPath };
      }
    }

    return next;
  }
}
