import type { SkillEntity } from '../entities/skill.entity';

export abstract class SkillServiceContract {
  abstract findAll(): Promise<SkillEntity[]>;
  abstract findById(id: string): Promise<SkillEntity | null>;
  abstract findByIds(ids: string[]): Promise<SkillEntity[]>;
  abstract findByGroup(groupId: string): Promise<SkillEntity[]>;
  abstract create(data: Partial<SkillEntity>): Promise<SkillEntity>;
  abstract update(id: string, data: Partial<SkillEntity>): Promise<SkillEntity>;
  abstract delete(id: string): Promise<void>;
}
