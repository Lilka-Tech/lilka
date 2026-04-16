import type { SkillEntity } from '../entities/skill.entity';

export abstract class SkillServiceContract {
  abstract findByIds(ids: string[]): Promise<SkillEntity[]>;
  abstract findByGroup(groupId: string): Promise<SkillEntity[]>;
}
