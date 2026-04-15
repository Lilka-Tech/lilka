import { Injectable } from '@nestjs/common';
import type { SkillEntity } from '../../domain/entities/skill.entity';
import type { SkillFileEntity } from '../../domain/entities/skill-file.entity';
import type { SkillGroupEntity } from '../../domain/entities/skill-group.entity';

@Injectable()
export class SkillFormatter {
  toSkillResponse(entity: SkillEntity) {
    return {
      id: entity.id,
      name: entity.name,
      description: entity.description,
      files: entity.files ? entity.files.map((file) => this.toSkillFileResponse(file)) : undefined,
      groupId: entity.groupId ?? null,
      group: entity.group
        ? {
            id: entity.group.id,
            name: entity.group.name,
            description: entity.group.description ?? null,
            icon: entity.group.icon ?? null,
          }
        : null,
    };
  }

  toSkillListResponse(entities: SkillEntity[]) {
    return entities.map((entity) => this.toSkillResponse(entity));
  }

  toSkillFileResponse(entity: SkillFileEntity) {
    return {
      id: entity.id,
      path: entity.path,
      content: entity.content,
    };
  }

  toSkillFileListResponse(entities: SkillFileEntity[]) {
    return entities.map((entity) => this.toSkillFileResponse(entity));
  }

  toSkillGroupResponse(entity: SkillGroupEntity) {
    return {
      id: entity.id,
      name: entity.name,
      description: entity.description ?? null,
      icon: entity.icon ?? null,
      skills: (entity.skills ?? []).map((skill) => ({
        id: skill.id,
        name: skill.name,
        description: skill.description,
      })),
    };
  }

  toSkillGroupListResponse(entities: SkillGroupEntity[]) {
    return entities.map((entity) => this.toSkillGroupResponse(entity));
  }
}
