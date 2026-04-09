import type { SkillEntity } from '../entities/skill.entity';
import type { SkillFileEntity } from '../entities/skill-file.entity';

export function toSkillFileDto(entity: SkillFileEntity) {
  return {
    id: entity.id,
    path: entity.path,
    content: entity.content,
  };
}

export function toSkillDto(entity: SkillEntity) {
  return {
    id: entity.id,
    name: entity.name,
    description: entity.description,
    files: entity.files?.map(toSkillFileDto),
  };
}

export function toSkillDtoList(entities: SkillEntity[]) {
  return entities.map(toSkillDto);
}
