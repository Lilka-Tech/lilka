import { homedir } from 'node:os';
import { type GitWorkspaceInspection, GitWorkspaceKind } from '@/server/shared/helpers/git-workspace.helper';
import type { ProjectEntity } from '../../domain/entities/project.entity';
import type { ProjectDetailResponse, ProjectListItemResponse } from '../dtos/project.dto';

export function toProjectListItemResponse(entity: ProjectEntity, workspace?: GitWorkspaceInspection): ProjectListItemResponse {
  const workspaceKind =
    workspace?.kind ??
    (entity.localFolderPath
      ? entity.localFolderPath === homedir()
        ? GitWorkspaceKind.Home
        : GitWorkspaceKind.SingleRepository
      : GitWorkspaceKind.Unconfigured);
  return {
    id: entity.id,
    name: entity.name,
    emoji: entity.emoji ?? null,
    description: entity.description ?? null,
    localFolderPath: entity.localFolderPath ?? null,
    workspaceKind,
    gitRepositories: workspace?.repositories ?? (workspaceKind === GitWorkspaceKind.SingleRepository && entity.localFolderPath ? [entity.localFolderPath] : []),
    harnessRepositoryPath: entity.harnessRepositoryPath ?? null,
    orphanedHarnessPath: entity.orphanedHarnessPath ?? null,
    harnessAdoptionStatus: entity.harnessAdoptionStatus ?? 'not_checked',
    harnessSharingEnabled: entity.harnessSharingEnabled ?? false,
    harnessDiscovery: entity.harnessDiscovery ?? null,
    recordingsTtlDays: entity.recordingsTtlDays ?? null,
    useRtk: entity.useRtk ?? false,
    injectMemoryContext: entity.injectMemoryContext ?? true,
    ownerId: entity.ownerId ?? null,
    remoteId: entity.remoteId ?? null,
    gitOrigins: entity.gitOrigins ?? [],
    linkedAgentIds: entity.linkedAgentIds ?? [],
    linkedAgencyIds: entity.linkedAgencyIds ?? (entity.linkedAgencyId ? [entity.linkedAgencyId] : []),
    createdAt: entity.createdAt.toISOString(),
    updatedAt: entity.updatedAt.toISOString(),
  };
}

export function toProjectDetailResponse(entity: ProjectEntity, conversationIds: string[], workspace?: GitWorkspaceInspection): ProjectDetailResponse {
  return {
    ...toProjectListItemResponse(entity, workspace),
    conversationIds,
  };
}

export function toProjectListResponse(entities: ProjectEntity[], workspaces?: Map<string, GitWorkspaceInspection>): ProjectListItemResponse[] {
  return entities.map((entity) => toProjectListItemResponse(entity, workspaces?.get(entity.id)));
}
