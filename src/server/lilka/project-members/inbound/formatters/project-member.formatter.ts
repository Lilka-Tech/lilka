import { Injectable } from '@nestjs/common';
import type { ProjectMemberEntity } from '../../domain/entities/project-member.entity';
import type { ProjectMemberItemResponse } from '../response-dtos/project-member.response-dto';

@Injectable()
export class ProjectMemberFormatter {
  toItemResponse(entity: ProjectMemberEntity): ProjectMemberItemResponse {
    return {
      id: entity.id,
      projectId: entity.projectId,
      userId: entity.userId,
      role: entity.role,
      joinedAt: entity.joinedAt.toISOString(),
    };
  }

  toListResponse(entities: ProjectMemberEntity[]): ProjectMemberItemResponse[] {
    return entities.map((entity) => this.toItemResponse(entity));
  }
}
