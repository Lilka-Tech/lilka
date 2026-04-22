import type { SkillExportView } from '../types/export-views';
import type { PackageSkill } from '../types/package.types';

export abstract class SkillPackageMapperContract {
  abstract toPackageSkill(skill: SkillExportView): PackageSkill;
}
