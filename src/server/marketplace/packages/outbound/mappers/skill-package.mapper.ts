import type { SkillEntity } from '@/server/lilka/skills/domain/entities/skill.entity';
import type { PackageSkill } from '../../domain/types/package.types';

export class SkillPackageMapper {
  static toPackageSkill(entity: SkillEntity): PackageSkill {
    return {
      name: entity.name,
      description: entity.description,
      groupName: entity.group?.name ?? null,
      files: (entity.files ?? []).map((f) => ({
        path: f.path,
        content: f.content,
      })),
    };
  }
}
