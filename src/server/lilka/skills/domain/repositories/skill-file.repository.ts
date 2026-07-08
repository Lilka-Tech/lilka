import { SkillFileEntity } from '../entities/skill-file.entity';

export abstract class SkillFileRepository {
  abstract findBySkillId(skillId: string): Promise<SkillFileEntity[]>;
  abstract findById(id: string): Promise<SkillFileEntity | null>;
  abstract create(data: { path: string; content: string; skill: { id: string } }): Promise<SkillFileEntity>;
  abstract update(id: string, data: { path?: string; content?: string }): Promise<SkillFileEntity | null>;
  abstract delete(id: string): Promise<import('typeorm').DeleteResult>;
  abstract deleteBySkillId(skillId: string): Promise<import('typeorm').DeleteResult>;
}
