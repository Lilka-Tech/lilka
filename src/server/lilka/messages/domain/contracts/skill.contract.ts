import type { SkillEntity } from '@/server/lilka/skills/domain/entities/skill.entity';

export abstract class SkillContract {
  abstract querySkills(): Promise<SkillEntity[]>;
}
