import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Between, type FindOptionsWhere, IsNull, Repository } from 'typeorm';
import {
  assertHistoryCurationEnvelopeUnchanged,
  assertHistoryDiagnosticWriteAllowed,
  HistoryDiagnosticRevokedError,
} from '@/server/lilka/memories/domain/services/history-diagnostic-write-guard';
import { TaskStatus } from '@/server/shared/enums/workflows/task-status.enum';
import { runSerializedManagerTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import { TaskEntity } from '../../domain/entities/task.entity';
import { TaskRepository } from '../../domain/repositories/task.repository';
import type { TaskCreatePayload as TaskCreateData, TaskType, TaskUpdatePayload as TaskUpdateData } from '../../domain/types/task.types';

@Injectable()
export class TaskRepositoryAdapter implements TaskRepository {
  constructor(
    @InjectPinoLogger(TaskRepository.name)
    private readonly logger: PinoLogger,
    @InjectRepository(TaskEntity)
    private readonly repo: Repository<TaskEntity>,
  ) {}

  async findAll(filter?: { type?: TaskType; status?: TaskEntity['status']; agencyId?: string; projectId?: string }) {
    this.logger.debug(`input=${JSON.stringify(filter)}`);
    const where: FindOptionsWhere<TaskEntity> = {};
    if (filter?.type) where.type = filter.type;
    if (filter?.status) where.status = filter.status;
    if (filter?.agencyId) where.agencyId = filter.agencyId;
    if (filter?.projectId) where.projectId = filter.projectId;
    const result = await this.repo.find({ where, relations: ['agency'], order: { createdAt: 'DESC' } });
    this.logger.debug('completed');
    return result;
  }

  async findById(id: string) {
    this.logger.debug(`input=${id}`);
    const result = await this.repo.findOne({ where: { id: id as string }, relations: ['agency'] });
    this.logger.debug('completed');
    return result;
  }

  async findByStatus(status: TaskEntity['status']) {
    this.logger.debug(`input=${status}`);
    const result = await this.repo.find({ where: { status }, relations: ['agency'] });
    this.logger.debug('completed');
    return result;
  }

  async findByAgencyId(agencyId: string, limit?: number) {
    this.logger.debug(`input=${agencyId} limit=${limit ?? 'none'}`);
    const result = await this.repo.find({
      where: { agencyId },
      relations: ['agency'],
      order: { createdAt: 'DESC' },
      ...(limit ? { take: limit } : {}),
    });
    this.logger.debug('completed');
    return result;
  }

  async findByAgencyWorkspace(agencyId: string, projectId: string | null | undefined, limit?: number) {
    this.logger.debug(`input=${agencyId} projectId=${projectId ?? 'none'} limit=${limit ?? 'none'}`);
    const direct = await this.findByAgencyId(agencyId, limit);
    if (!projectId) return direct;

    const delegated = await this.repo
      .createQueryBuilder('task')
      .leftJoinAndSelect('task.agency', 'agency')
      .where('task.projectId = :projectId', { projectId })
      .andWhere('task.agencyId != :agencyId', { agencyId })
      .andWhere('task.stepExecutions LIKE :pattern', { pattern: `%"agencyId":"${agencyId}"%` })
      .orderBy('task.createdAt', 'DESC')
      .take(limit ?? 50)
      .getMany();

    const seen = new Set(direct.map((task) => task.id));
    const merged = [...direct];
    for (const task of delegated) {
      if (seen.has(task.id)) continue;
      seen.add(task.id);
      merged.push(task);
    }
    merged.sort((left, right) => new Date(right.createdAt).getTime() - new Date(left.createdAt).getTime());
    this.logger.debug(`completed merged=${merged.length}`);
    return limit ? merged.slice(0, limit) : merged;
  }

  async findByDependsOnTaskId(dependsOnTaskId: string, statuses?: TaskEntity['status'][]) {
    this.logger.debug(`input=${JSON.stringify({ dependsOnTaskId, statuses })}`);
    const where: FindOptionsWhere<TaskEntity>[] = statuses ? statuses.map((status) => ({ dependsOnTaskId, status })) : [{ dependsOnTaskId }];
    const result = await this.repo.find({ where, relations: ['agency'] });
    this.logger.debug('completed');
    return result;
  }

  async findBySpawnedByTaskId(spawnedByTaskId: string) {
    this.logger.debug(`input=${spawnedByTaskId}`);
    const result = await this.repo.find({
      where: { spawnedByTaskId },
      relations: ['agency'],
      order: { createdAt: 'ASC' },
    });
    this.logger.debug('completed');
    return result;
  }

  async create(data: TaskCreateData) {
    this.logger.debug(`Creating task: ${JSON.stringify({ id: data.id, type: data.type, projectId: data.projectId, agencyId: data.agencyId })}`);
    const task = this.repo.create({
      ...(data.id ? { id: data.id } : {}),
      type: data.type,
      input: data.input ?? '',
      agencyId: data.agencyId as string,
      projectId: data.projectId ?? null,
      triggerExecution: data.triggerExecution ?? null,
      stepId: data.stepId as string,
      commandId: data.commandId as string,
      targetStepId: data.targetStepId as string,
      startStepId: data.startStepId as string,
      dependsOnTaskId: data.dependsOnTaskId as string,
      spawnedByTaskId: data.spawnedByTaskId as string,
      context: data.context,
      attachments: data.attachments ?? null,
      userProfileId: data.userProfileId,
      agentId: data.agentId,
      status: TaskStatus.PENDING,
      collaborationProtocolVersion: 3,
      completedStepIds: [],
      stepExecutions: [],
      useWorktree: data.useWorktree ?? false,
      worktreeBaseBranch: data.worktreeBaseBranch ?? null,
      prAgentId: data.prAgentId ?? null,
      workspaceStrategy: data.workspaceStrategy ?? null,
      workspaceSelection: data.workspaceSelection ?? null,
      workspaceBaseSha: data.workspaceBaseSha ?? null,
    });
    const saved = await this.repo.save(task);
    const result = await this.findById(saved.id);
    this.logger.debug('completed');
    return result;
  }

  async createMany(inputs: TaskCreateData[]) {
    this.logger.debug(`Creating tasks: count=${inputs.length}`);
    const tasks = inputs.map((input) =>
      this.repo.create({
        ...(input.id ? { id: input.id } : {}),
        type: input.type,
        input: input.input ?? '',
        agencyId: input.agencyId as string,
        projectId: input.projectId ?? null,
        triggerExecution: input.triggerExecution ?? null,
        stepId: input.stepId as string,
        commandId: input.commandId as string,
        targetStepId: input.targetStepId as string,
        startStepId: input.startStepId as string,
        dependsOnTaskId: input.dependsOnTaskId as string,
        spawnedByTaskId: input.spawnedByTaskId as string,
        context: input.context,
        attachments: input.attachments ?? null,
        userProfileId: input.userProfileId,
        agentId: input.agentId,
        status: TaskStatus.PENDING,
        collaborationProtocolVersion: 3,
        completedStepIds: [],
        stepExecutions: [],
        useWorktree: input.useWorktree ?? false,
        worktreeBaseBranch: input.worktreeBaseBranch ?? null,
        prAgentId: input.prAgentId ?? null,
        workspaceStrategy: input.workspaceStrategy ?? null,
        workspaceBaseSha: input.workspaceBaseSha ?? null,
      }),
    );
    const saved = await this.repo.save(tasks);
    const result = this.repo.find({
      where: saved.map((t) => ({ id: t.id as string })),
      relations: ['agency'],
    });
    this.logger.debug('completed');
    return result;
  }

  async update(input: TaskUpdateData) {
    this.logger.debug(`Updating task: ${input.id}`);
    const { id, ...fields } = input;
    const clean: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(fields)) {
      if (v !== undefined) clean[k] = v;
    }
    if (Object.keys(clean).length > 0) {
      if (this.repo.manager) {
        await runSerializedManagerTransaction(this.repo.manager, async (manager) => {
          await assertHistoryDiagnosticWriteAllowed(manager, id);
          if ('triggerExecution' in clean) {
            const existing = await manager.getRepository(TaskEntity).findOneByOrFail({ id });
            assertHistoryCurationEnvelopeUnchanged(existing.triggerExecution, clean.triggerExecution as TaskEntity['triggerExecution']);
          }
          await manager.getRepository(TaskEntity).update(id, clean);
        });
      } else {
        await this.repo.update(id as string, clean);
      }
    }
    const result = await this.findById(id);
    this.logger.debug('completed');
    return result;
  }

  async delete(id: string) {
    this.logger.debug(`input=${id}`);
    const task = await this.findById(id);
    if (task) await this.repo.delete(id as string);
    this.logger.debug('completed');
    return task;
  }

  async save(task: TaskEntity) {
    this.logger.debug(`input=${task.id}`);
    if (this.repo.manager) {
      await runSerializedManagerTransaction(this.repo.manager, async (manager) => {
        const existing = await manager.getRepository(TaskEntity).findOne({ where: { id: task.id } });
        if (existing) {
          await assertHistoryDiagnosticWriteAllowed(manager, task.id);
          assertHistoryCurationEnvelopeUnchanged(existing.triggerExecution, task.triggerExecution);
        } else if (task.triggerExecution?.curation) {
          throw new Error('Curation tasks must be created through authorized admission');
        }
        await manager.getRepository(TaskEntity).save(task);
      });
    } else {
      await this.repo.save(task);
    }
    const result = this.findById(task.id) as Promise<TaskEntity>;
    this.logger.debug('completed');
    return result;
  }

  async updateStatus(id: string, status: TaskEntity['status']) {
    this.logger.debug(`input=${JSON.stringify({ id, status })}`);
    if (this.repo.manager) {
      await runSerializedManagerTransaction(this.repo.manager, async (manager) => {
        try {
          await assertHistoryDiagnosticWriteAllowed(manager, id);
        } catch (error) {
          if (!(error instanceof HistoryDiagnosticRevokedError)) throw error;
          // Status-only writes do not prove the runner stopped. Preserve its
          // lease even when accepting a terminal cancellation marker.
          if (status === TaskStatus.COMPLETED || status === TaskStatus.FAILED || status === TaskStatus.CANCELLED) {
            await manager.getRepository(TaskEntity).update(id, { status: TaskStatus.CANCELLED });
          }
          return;
        }
        await manager.getRepository(TaskEntity).update(id, { status });
      });
    } else {
      await this.repo.update(id as string, { status });
    }
    this.logger.debug('completed');
  }

  async updateExecutionState(id: string, status: TaskEntity['status'], output?: string | null) {
    this.logger.debug(`Updating task execution: ${JSON.stringify({ id, status, hasOutput: output !== undefined })}`);
    const fields = {
      status,
      ...(output !== undefined ? { output } : {}),
      ...(status === TaskStatus.COMPLETED || status === TaskStatus.FAILED || status === TaskStatus.CANCELLED
        ? { executionRunnerId: null, executionHeartbeatAt: null }
        : {}),
    };
    if (this.repo.manager) {
      await runSerializedManagerTransaction(this.repo.manager, async (manager) => {
        const repository = manager.getRepository(TaskEntity);
        try {
          await assertHistoryDiagnosticWriteAllowed(manager, id);
        } catch (error) {
          if (!(error instanceof HistoryDiagnosticRevokedError)) throw error;
          // A late callback may finalize the runner, but must never republish
          // its private output or move a revoked task back into execution.
          if (status === TaskStatus.COMPLETED || status === TaskStatus.FAILED || status === TaskStatus.CANCELLED) {
            await repository.update(id, { status: TaskStatus.CANCELLED, executionRunnerId: null, executionHeartbeatAt: null });
          }
          return;
        }
        await repository.update(id, fields);
      });
    } else {
      await this.repo.update(id, fields);
    }
    this.logger.debug('completed');
  }

  async claimPendingExecutionLease(id: string, runnerId: string, now: Date): Promise<boolean> {
    return this.withAuthorizedExecutionLease(id, async (repository) => {
      const result = await repository
        .createQueryBuilder()
        .update(TaskEntity)
        .set({ status: TaskStatus.RUNNING, executionRunnerId: runnerId, executionHeartbeatAt: now })
        .where('id = :id AND status = :status', { id, status: TaskStatus.PENDING })
        .execute();
      return (result.affected ?? 0) === 1;
    });
  }

  private async withAuthorizedExecutionLease(id: string, operation: (repository: Repository<TaskEntity>) => Promise<boolean>): Promise<boolean> {
    if (!this.repo.manager) return operation(this.repo);
    return runSerializedManagerTransaction(this.repo.manager, async (manager) => {
      const repository = manager.getRepository(TaskEntity);
      if (!(await repository.findOne({ where: { id }, select: { id: true } }))) return false;
      try {
        await assertHistoryDiagnosticWriteAllowed(manager, id);
      } catch (error) {
        if (error instanceof HistoryDiagnosticRevokedError) return false;
        throw error;
      }
      return operation(repository);
    });
  }

  async heartbeatExecutionLease(id: string, runnerId: string, now: Date): Promise<boolean> {
    const result = await this.repo
      .createQueryBuilder()
      .update(TaskEntity)
      .set({ executionHeartbeatAt: now })
      .where('id = :id AND status = :status AND executionRunnerId = :runnerId', { id, status: TaskStatus.RUNNING, runnerId })
      .execute();
    return (result.affected ?? 0) === 1;
  }

  async releaseExecutionLease(id: string, runnerId: string): Promise<void> {
    await this.repo
      .createQueryBuilder()
      .update(TaskEntity)
      .set({ executionRunnerId: null, executionHeartbeatAt: null })
      .where('id = :id AND executionRunnerId = :runnerId', { id, runnerId })
      .execute();
  }

  async findStaleRunningExecutions(staleBefore: Date): Promise<TaskEntity[]> {
    return this.repo
      .createQueryBuilder('task')
      .leftJoinAndSelect('task.agency', 'agency')
      .where('task.status = :status', { status: TaskStatus.RUNNING })
      .andWhere('(task.executionHeartbeatAt IS NULL OR task.executionHeartbeatAt <= :staleBefore)', { staleBefore })
      .orderBy('task.updatedAt', 'ASC')
      .getMany();
  }

  async requeueStaleExecution(id: string, staleBefore: Date): Promise<boolean> {
    return this.withAuthorizedExecutionLease(id, async (repository) => {
      const result = await repository
        .createQueryBuilder()
        .update(TaskEntity)
        .set({ status: TaskStatus.PENDING, executionRunnerId: null, executionHeartbeatAt: null })
        .where('id = :id AND status = :status', { id, status: TaskStatus.RUNNING })
        .andWhere('(executionHeartbeatAt IS NULL OR executionHeartbeatAt <= :staleBefore)', { staleBefore })
        .execute();
      return (result.affected ?? 0) === 1;
    });
  }

  async resetForRetry(id: string) {
    this.logger.debug(`input=${id}`);
    const fields = {
      status: TaskStatus.PENDING,
      completedStepIds: [],
      stepExecutions: [],
      output: null,
      agentFinalReport: null,
      worktreeHeadSha: null,
      worktreePersistedAt: null,
      worktreePath: null,
      executionRunnerId: null,
      executionHeartbeatAt: null,
    };
    if (this.repo.manager) {
      await runSerializedManagerTransaction(this.repo.manager, async (manager) => {
        await assertHistoryDiagnosticWriteAllowed(manager, id);
        await manager.getRepository(TaskEntity).update(id, fields);
      });
    } else {
      await this.repo.update(id, fields);
    }
    this.logger.debug('completed');
  }

  async prepareForResume(id: string) {
    this.logger.debug(`input=${id}`);
    if (this.repo.manager) {
      await runSerializedManagerTransaction(this.repo.manager, async (manager) => {
        await assertHistoryDiagnosticWriteAllowed(manager, id);
        const repository = manager.getRepository(TaskEntity);
        const task = await repository.findOneByOrFail({ id });
        await repository.update(id, {
          status: TaskStatus.PENDING,
          stepExecutions: (task.stepExecutions ?? []).filter((record) => record.status !== 'running'),
          executionRunnerId: null,
          executionHeartbeatAt: null,
        });
      });
      this.logger.debug('completed');
      return;
    }
    const task = await this.findById(id);
    const stepExecutions = (task?.stepExecutions ?? []).filter((record) => record.status !== 'running');
    await this.repo.update(id as string, {
      status: TaskStatus.PENDING,
      stepExecutions,
      executionRunnerId: null,
      executionHeartbeatAt: null,
    });
    this.logger.debug('completed');
  }

  async updateExecutionMetrics(
    id: string,
    metrics: {
      tokensIn?: number | null;
      tokensOut?: number | null;
      costUsd?: number | null;
      costStatus?: TaskEntity['costStatus'];
      durationMs?: number | null;
    },
  ) {
    this.logger.debug(`input=${JSON.stringify({ id, metrics })}`);
    const clean: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(metrics)) {
      if (v !== undefined) clean[k] = v;
    }
    if (Object.keys(clean).length > 0) {
      await this.repo.update(id as string, clean);
    }
    this.logger.debug('completed');
  }

  async findUsageInPeriodForProfile(
    userProfileId: string,
    periodStart: Date,
    periodEnd: Date,
  ): Promise<Array<{ tokensIn: number | null; tokensOut: number | null; costUsd: number | null; status: TaskEntity['status'] }>> {
    this.logger.debug(`input=${JSON.stringify({ userProfileId, periodStart, periodEnd })}`);
    const rows = await this.repo.find({
      where: [
        { createdAt: Between(periodStart, periodEnd), userProfileId },
        { createdAt: Between(periodStart, periodEnd), userProfileId: IsNull() },
      ],
      select: ['tokensIn', 'tokensOut', 'costUsd', 'status'],
    });
    this.logger.debug(`completed rows=${rows.length}`);
    return rows.map((r) => ({
      tokensIn: r.tokensIn ?? null,
      tokensOut: r.tokensOut ?? null,
      costUsd: r.costUsd ?? null,
      status: r.status as TaskEntity['status'],
    }));
  }

  async findUsageForAgent(
    agentId: string,
    sinceDate: Date,
    userProfileId?: string,
  ): Promise<{
    executions: number;
    tokensTotal: number;
    costUsdTotal: number | null;
    localExecutions: number;
    pricedExecutions: number;
    unpricedExecutions: number;
    durationMsAvg: number | null;
  }> {
    this.logger.debug(`input=${JSON.stringify({ agentId, sinceDate, userProfileId })}`);
    let query = this.repo
      .createQueryBuilder('task')
      .leftJoin('step_entity', 's', 's.id = task.stepId')
      .where('task.createdAt >= :since', { since: sinceDate })
      .andWhere('(task.agentId = :agentId OR s.agentId = :agentId)', { agentId });
    if (userProfileId) {
      query = query.andWhere('(task.userProfileId = :userProfileId OR task.userProfileId IS NULL)', { userProfileId });
    }
    const rows = await query.getMany();

    let tokensTotal = 0;
    let costUsdTotal = 0;
    let localExecutions = 0;
    let pricedExecutions = 0;
    let unpricedExecutions = 0;
    const durations: number[] = [];
    for (const t of rows) {
      tokensTotal += (t.tokensIn ?? 0) + (t.tokensOut ?? 0);
      if (t.costStatus === 'local') localExecutions += 1;
      else if (t.costStatus === 'calculated') {
        pricedExecutions += 1;
        costUsdTotal += t.costUsd ?? 0;
      } else unpricedExecutions += 1;
      if (t.durationMs != null) durations.push(t.durationMs);
    }
    const durationMsAvg = durations.length > 0 ? Math.round(durations.reduce((a, b) => a + b, 0) / durations.length) : null;
    const result = {
      executions: rows.length,
      tokensTotal,
      costUsdTotal: unpricedExecutions > 0 ? null : costUsdTotal,
      localExecutions,
      pricedExecutions,
      unpricedExecutions,
      durationMsAvg,
    };
    this.logger.debug('completed');
    return result;
  }
}
