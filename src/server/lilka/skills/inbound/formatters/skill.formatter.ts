import { Injectable } from '@nestjs/common';
import type { SkillEntity } from '../../domain/entities/skill.entity';
import type { SkillFileEntity } from '../../domain/entities/skill-file.entity';
import type { SkillGroupEntity } from '../../domain/entities/skill-group.entity';

@Injectable()
export class SkillFormatter {
  toDto(entity: SkillEntity) {
    return {
      id: entity.id,
      name: entity.name,
      description: entity.description,
      files: entity.files ? entity.files.map((file) => this.toFileDto(file)) : undefined,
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

  toDtoList(entities: SkillEntity[]) {
    return entities.map((entity) => this.toDto(entity));
  }

  toFileDto(entity: SkillFileEntity) {
    return {
      id: entity.id,
      path: entity.path,
      content: entity.content,
    };
  }

  toFileDtoList(entities: SkillFileEntity[]) {
    return entities.map((entity) => this.toFileDto(entity));
  }

  toGroupDto(entity: SkillGroupEntity) {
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

  toGroupDtoList(entities: SkillGroupEntity[]) {
    return entities.map((entity) => this.toGroupDto(entity));
  }
}
