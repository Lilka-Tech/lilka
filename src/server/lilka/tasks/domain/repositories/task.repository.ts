import { TaskEntity } from '../entities/task.entity';
import type { TaskCreatePayload as TaskCreateData, TaskType, TaskUpdatePayload as TaskUpdateData } from '../types/task.types';

export abstract class TaskRepository {
  abstract findAll(filter?: { type?: TaskType; status?: TaskEntity['status']; agencyId?: string; projectId?: string }): Promise<TaskEntity[]>;
  abstract findById(id: string): Promise<TaskEntity | null>;
  abstract getStoredFieldRange(
    id: string,
    field: string,
    offset?: number,
    limitBytes?: number,
  ): Promise<{ field: string; offset: number; nextOffset: number | null; totalCharacters: number; text: string; offsetUnit: 'unicode-code-points' }>;
  abstract findMetadataById(id: string): Promise<TaskEntity | null>;
  abstract findByStatus(status: TaskEntity['status']): Promise<TaskEntity[]>;
  abstract findByAgencyId(agencyId: string, limit?: number): Promise<TaskEntity[]>;
  abstract findMetadataByAgencyWorkspace(agencyId: string, limit?: number): Promise<Array<{ task: TaskEntity; originalBytes: number }>>;
  abstract findByAgencyWorkspace(agencyId: string, projectId: string | null | undefined, limit?: number): Promise<TaskEntity[]>;
  abstract findByDependsOnTaskId(dependsOnTaskId: string, statuses?: TaskEntity['status'][]): Promise<TaskEntity[]>;
  abstract findBySpawnedByTaskId(spawnedByTaskId: string): Promise<TaskEntity[]>;
  abstract create(data: TaskCreateData): Promise<TaskEntity | null>;
  abstract createMany(inputs: TaskCreateData[]): Promise<TaskEntity[]>;
  abstract update(input: TaskUpdateData): Promise<TaskEntity | null>;
  abstract delete(id: string): Promise<TaskEntity | null>;
  abstract save(task: TaskEntity): Promise<TaskEntity>;
  abstract updateStatus(id: string, status: TaskEntity['status']): Promise<void>;
  abstract updateExecutionState(id: string, status: TaskEntity['status'], output?: string | null): Promise<void>;
  abstract claimPendingExecutionLease(id: string, runnerId: string, now: Date): Promise<boolean>;
  abstract heartbeatExecutionLease(id: string, runnerId: string, now: Date): Promise<boolean>;
  abstract releaseExecutionLease(id: string, runnerId: string): Promise<void>;
  claimHumanGateResolution?(id: string, patch: Pick<TaskUpdateData, 'stepId' | 'completedStepIds' | 'stepExecutions' | 'pendingResumeRoute'>): Promise<boolean>;
  abstract findStaleRunningExecutions(staleBefore: Date): Promise<TaskEntity[]>;
  abstract requeueStaleExecution(id: string, staleBefore: Date): Promise<boolean>;
  abstract resetForRetry(id: string): Promise<void>;
  abstract prepareForResume(id: string): Promise<void>;
  abstract updateExecutionMetrics(
    id: string,
    metrics: {
      tokensIn?: number | null;
      tokensOut?: number | null;
      costUsd?: number | null;
      costStatus?: TaskEntity['costStatus'];
      durationMs?: number | null;
    },
  ): Promise<void>;
  abstract findUsageInPeriodForProfile(
    userProfileId: string,
    periodStart: Date,
    periodEnd: Date,
  ): Promise<Array<{ tokensIn: number | null; tokensOut: number | null; costUsd: number | null; status: TaskEntity['status'] }>>;
  abstract findUsageForAgent(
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
  }>;
}
