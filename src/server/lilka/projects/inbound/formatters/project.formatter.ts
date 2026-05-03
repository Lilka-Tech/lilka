import { Injectable } from '@nestjs/common';
import type { ProjectEntity } from '../../domain/entities/project.entity';
import type { ProjectDetailResponse, ProjectListItemResponse } from '../response-dtos/project.response-dto';

@Injectable()
export class ProjectFormatter {
  toListItemResponse(entity: ProjectEntity): ProjectListItemResponse {
    return {
      id: entity.id,
      name: entity.name,
      emoji: entity.emoji ?? null,
      description: entity.description ?? null,
      linkedAgentIds: entity.linkedAgentIds ?? [],
      linkedAgencyIds: entity.linkedAgencyIds ?? (entity.linkedAgencyId ? [entity.linkedAgencyId] : []),
      createdAt: entity.createdAt.toISOString(),
      updatedAt: entity.updatedAt.toISOString(),
    };
  }

  toDetailResponse(entity: ProjectEntity, conversationIds: string[]): ProjectDetailResponse {
    return {
      ...this.toListItemResponse(entity),
      conversationIds,
    };
  }

  toListResponse(entities: ProjectEntity[]): ProjectListItemResponse[] {
    return entities.map((entity) => this.toListItemResponse(entity));
  }
}
