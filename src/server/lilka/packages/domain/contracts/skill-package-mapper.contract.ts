import { SkillEntity } from '@/server/lilka/skills/domain/entities/skill.entity';
import type { PackageSkill } from '../types/package.types';

export abstract class SkillPackageMapperContract {
  abstract toPackageSkill(skill: SkillEntity): PackageSkill;
}
