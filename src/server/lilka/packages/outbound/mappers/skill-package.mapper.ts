import { Injectable } from '@nestjs/common';
import type { SkillEntity } from '@/server/lilka/skills/domain/entities/skill.entity';
import { SkillPackageMapperContract } from '../../domain/contracts/skill-package-mapper.contract';
import type { PackageSkill } from '../../domain/types/package.types';

@Injectable()
export class SkillPackageMapper extends SkillPackageMapperContract {
  toPackageSkill(entity: SkillEntity): PackageSkill {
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
