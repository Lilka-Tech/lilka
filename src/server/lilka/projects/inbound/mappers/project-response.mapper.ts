import type { ProjectEntity } from '../../domain/entities/project.entity';
import type { ProjectDetailResponse, ProjectListItemResponse } from '../dtos/project.dto';

export function toProjectListItemResponse(entity: ProjectEntity): ProjectListItemResponse {
  return {
    id: entity.id,
    name: entity.name,
    icon: entity.icon ?? null,
      image: entity.image ?? null,
    description: entity.description ?? null,
    localFolderPath: entity.localFolderPath ?? null,
    recordingsTtlDays: entity.recordingsTtlDays ?? null,
    linkedAgentIds: entity.linkedAgentIds ?? [],
    linkedAgencyIds: entity.linkedAgencyIds ?? (entity.linkedAgencyId ? [entity.linkedAgencyId] : []),
    createdAt: entity.createdAt.toISOString(),
    updatedAt: entity.updatedAt.toISOString(),
  };
}

export function toProjectDetailResponse(entity: ProjectEntity, conversationIds: string[]): ProjectDetailResponse {
  return {
    ...toProjectListItemResponse(entity),
    conversationIds,
  };
}

export function toProjectListResponse(entities: ProjectEntity[]): ProjectListItemResponse[] {
  return entities.map((entity) => toProjectListItemResponse(entity));
}
