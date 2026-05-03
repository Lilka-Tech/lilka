import { Injectable } from '@nestjs/common';
import { SkillFilePathPolicy } from '@/server/lilka/skills/domain/services/skill-file-path.policy';
import type { PackageSkill, SkillExportView } from '../../domain/dtos/package.dto';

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
