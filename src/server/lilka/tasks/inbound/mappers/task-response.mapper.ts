import type { TaskEntity } from '../../domain/entities/task.entity';
import type { TaskResponse } from '../dtos/task.dto';

export function toTaskResponse(entity: TaskEntity): TaskResponse {
  return {
    id: entity.id,
    type: entity.type,
    status: entity.status,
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
    worktreeCompletionAction: entity.worktreeCompletionAction ?? 'none',
    worktreeBranch: entity.worktreeBranch ?? null,
    worktreePath: entity.worktreePath ?? null,
    worktreeHeadSha: entity.worktreeHeadSha ?? null,
    workspaceLineageId: entity.workspaceLineageId ?? null,
    workspaceStrategy: entity.workspaceStrategy ?? null,
    workspaceBaseSha: entity.workspaceBaseSha ?? null,
    parentRevisionId: entity.parentRevisionId ?? null,
    taskRevisionId: entity.taskRevisionId ?? null,
    agentFinalReport: entity.agentFinalReport ?? null,
    terminalOutcome: entity.terminalOutcome ?? null,
    worktreePersistedAt: entity.worktreePersistedAt ?? null,
    prAgentId: entity.prAgentId ?? null,
    tokensIn: entity.tokensIn ?? null,
    tokensOut: entity.tokensOut ?? null,
    costUsd: entity.costUsd ?? null,
    durationMs: entity.durationMs ?? null,
    createdAt: entity.createdAt,
    updatedAt: entity.updatedAt,
  };
}

export function toTaskListResponse(entities: TaskEntity[]): TaskResponse[] {
  return entities.map((entity) => toTaskResponse(entity));
}
