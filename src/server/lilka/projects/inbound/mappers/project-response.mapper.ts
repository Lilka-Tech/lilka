import { type GitWorkspaceInspection, GitWorkspaceKind, isHomeProjectPath } from '@/server/shared/helpers/git-workspace.helper';
import type { ProjectEntity } from '../../domain/entities/project.entity';
import type { ProjectDetailResponse, ProjectListItemResponse } from '../dtos/project.dto';

export interface ProjectListMetrics {
  linesCount: number;
  tasksCount: number;
  lastActivityAt: string | null;
}

export function toProjectListItemResponse(entity: ProjectEntity, workspace?: GitWorkspaceInspection, metrics?: ProjectListMetrics): ProjectListItemResponse {
  const workspaceKind =
    workspace?.kind ??
    (entity.localFolderPath
      ? isHomeProjectPath(entity.localFolderPath)
        ? GitWorkspaceKind.Home
        : GitWorkspaceKind.PlainFolder
      : GitWorkspaceKind.Unconfigured);
  const linkedAgencyIds = entity.linkedAgencyIds ?? (entity.linkedAgencyId ? [entity.linkedAgencyId] : []);
  const subprojectPaths = Array.isArray(entity.subprojects) ? entity.subprojects.map((subproject) => subproject.path).filter(Boolean) : [];
  const updatedAtIso = entity.updatedAt.toISOString();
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
    systemOneSettings: entity.systemOneSettings ?? null,
    ownerId: entity.ownerId ?? null,
    remoteId: entity.remoteId ?? null,
    gitOrigins: entity.gitOrigins ?? [],
    linkedAgentIds: entity.linkedAgentIds ?? [],
    linkedAgencyIds,
    subprojectPaths,
    linesCount: metrics?.linesCount ?? linkedAgencyIds.length,
    tasksCount: metrics?.tasksCount ?? 0,
    lastActivityAt: metrics?.lastActivityAt ?? updatedAtIso,
    createdAt: entity.createdAt.toISOString(),
    updatedAt: updatedAtIso,
  };
}

export function toProjectDetailResponse(entity: ProjectEntity, conversationIds: string[], workspace?: GitWorkspaceInspection): ProjectDetailResponse {
  return {
    ...toProjectListItemResponse(entity, workspace),
    conversationIds,
  };
}

export function toProjectListResponse(
  entities: ProjectEntity[],
  workspaces?: Map<string, GitWorkspaceInspection>,
  metricsByProjectId?: Map<string, ProjectListMetrics>,
): ProjectListItemResponse[] {
  return entities.map((entity) => toProjectListItemResponse(entity, workspaces?.get(entity.id), metricsByProjectId?.get(entity.id)));
}
