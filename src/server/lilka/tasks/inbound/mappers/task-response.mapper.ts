import { TaskType } from '@/server/shared/enums/workflows/task-type.enum';
import type { TaskEntity } from '../../domain/entities/task.entity';
import type { CloudTaskDispatchPayload } from '../../domain/types/task.types';
import type { TaskResponse } from '../dtos/task.dto';

function extractCloudTaskInput(trigger: Record<string, unknown>): string | null {
  const payload = trigger.payload;
  if (typeof payload === 'string') return payload;
  if (payload && typeof payload === 'object' && 'input' in payload) {
    const input = (payload as { input?: unknown }).input;
    if (typeof input === 'string') return input;
  }
  if (typeof trigger.input === 'string') return trigger.input;
  return null;
}

export function cloudTaskToTaskResponse(cloudTask: CloudTaskDispatchPayload): TaskResponse {
  return {
    id: cloudTask.id,
    type: TaskType.AGENCY,
    status: cloudTask.status,
    executionVenue: 'cloud',
    input: extractCloudTaskInput(cloudTask.trigger),
    output: cloudTask.output,
    agencyId: cloudTask.agencyId,
    projectId: cloudTask.projectId,
    createdAt: new Date(cloudTask.createdAt),
    updatedAt: new Date(cloudTask.updatedAt),
    archivedAt: cloudTask.terminalAt ? new Date(cloudTask.terminalAt) : null,
  };
}

export function toTaskResponse(entity: TaskEntity): TaskResponse {
  return {
    id: entity.id,
    type: entity.type,
    status: entity.status,
    executionVenue: null,
    input: entity.input ?? null,
    output: entity.output ?? null,
    agencyId: entity.agencyId ?? null,
    projectId: entity.projectId ?? null,
    debugTraceId: entity.debugTraceId ?? null,
    collaborationProtocolVersion: entity.collaborationProtocolVersion ?? null,
    stepId: entity.stepId ?? null,
    commandId: entity.commandId ?? null,
    agentId: entity.agentId ?? null,
    targetStepId: entity.targetStepId ?? null,
    startStepId: entity.startStepId ?? null,
    dependsOnTaskId: entity.dependsOnTaskId ?? null,
    spawnedByTaskId: entity.spawnedByTaskId ?? null,
    completedStepIds: entity.completedStepIds ?? null,
    stepExecutions: entity.stepExecutions ?? null,
    agencyVersionId: entity.agencyVersionId ?? null,
    agencyVersionLabel: entity.agencyVersionLabel ?? null,
    agentVersions: entity.agentVersions ?? null,
    context: entity.context ?? null,
    useWorktree: entity.useWorktree ?? false,
    worktreeBaseBranch: entity.worktreeBaseBranch ?? null,
    worktreeBranch: entity.worktreeBranch ?? null,
    worktreePath: entity.worktreePath ?? null,
    worktreeHeadSha: entity.worktreeHeadSha ?? null,
    workspaceStrategy: entity.workspaceStrategy ?? null,
    workspaceBaseSha: entity.workspaceBaseSha ?? null,
    workspaceExecutionSnapshot: entity.workspaceExecutionSnapshot ?? null,
    taskRevisionId: entity.taskRevisionId ?? null,
    terminalOutcome: entity.terminalOutcome ?? null,
    worktreePersistedAt: entity.worktreePersistedAt ?? null,
    prAgentId: entity.prAgentId ?? null,
    tokensIn: entity.tokensIn ?? null,
    tokensOut: entity.tokensOut ?? null,
    costUsd: entity.costUsd ?? null,
    costStatus: entity.costStatus ?? null,
    durationMs: entity.durationMs ?? null,
    archivedAt: entity.archivedAt ?? null,
    createdAt: entity.createdAt,
    updatedAt: entity.updatedAt,
  };
}

export function toTaskListResponse(entities: TaskEntity[]): TaskResponse[] {
  return entities.map((entity) => toTaskResponse(entity));
}
