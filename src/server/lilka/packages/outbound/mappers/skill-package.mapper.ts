import { Injectable } from '@nestjs/common';
import type { SkillExportView } from '../../domain/types/export-views';
import type { PackageSkill } from '../../domain/types/package.types';

@Injectable()
export class SkillPackageMapper {
  toPackageSkill(skill: SkillExportView): PackageSkill {
    return {
      name: skill.name,
      description: skill.description,
      groupName: skill.group?.name ?? null,
      files: (skill.files ?? []).map((f) => ({
        path: f.path,
        content: f.content,
      })),
    };
  }
}
