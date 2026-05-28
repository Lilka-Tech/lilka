import { Injectable } from '@nestjs/common';
import type { PackageSkill } from '@/server/lilka/packages/domain/types/package.types';
import { SkillFilePathPolicy } from '@/server/lilka/skills/domain/services/skill-file-path.policy';
import type { SkillExportView } from '../../domain/contracts/package-resource.contract';

@Injectable()
export class SkillPackageMapper {
  toPackageSkill(skill: SkillExportView): PackageSkill {
    return {
      name: skill.name,
      description: skill.description,
      groupName: skill.group?.name ?? null,
      files: SkillFilePathPolicy.filterSkillFiles(skill.files ?? []).map((f) => ({
        path: f.path,
        content: f.content,
      })),
    };
  }
}
