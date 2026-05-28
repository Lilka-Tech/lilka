import { Injectable } from '@nestjs/common';
import type { SkillEntity } from '../../domain/entities/skill.entity';
import type { SkillFileEntity } from '../../domain/entities/skill-file.entity';
import type { SkillGroupEntity } from '../../domain/entities/skill-group.entity';
import type { SkillWithFiles } from '../../domain/repositories/skill.repository';
import type { SkillGroupWithSkills } from '../../domain/repositories/skill-group.repository';

type SkillFileView = Pick<SkillFileEntity, 'id' | 'path' | 'content'>;

@Injectable()
export class SkillFormatter {
  toSkillResponse(entity: SkillEntity | SkillWithFiles) {
    const files = 'files' in entity ? entity.files : undefined;
    return {
      id: entity.id,
      name: entity.name,
      description: entity.description,
      files: files ? files.map((file) => this.toSkillFileResponse(file)) : undefined,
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

  toSkillListResponse(entities: Array<SkillEntity | SkillWithFiles>) {
    return entities.map((entity) => this.toSkillResponse(entity));
  }

  toSkillFileResponse(entity: SkillFileView) {
    return {
      id: entity.id,
      path: entity.path,
      content: entity.content,
    };
  }

  toSkillFileListResponse(entities: SkillFileView[]) {
    return entities.map((entity) => this.toSkillFileResponse(entity));
  }

  toSkillGroupResponse(entity: SkillGroupEntity | SkillGroupWithSkills) {
    const skills = 'skills' in entity ? entity.skills : [];
    return {
      id: entity.id,
      name: entity.name,
      description: entity.description ?? null,
      icon: entity.icon ?? null,
      skills: (skills ?? []).map((skill) => ({
        id: skill.id,
        name: skill.name,
        description: skill.description,
      })),
    };
  }

  toSkillGroupListResponse(entities: Array<SkillGroupEntity | SkillGroupWithSkills>) {
    return entities.map((entity) => this.toSkillGroupResponse(entity));
  }
}
