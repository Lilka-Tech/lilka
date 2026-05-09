import { SkillEntity } from '@/server/lilka/skills/domain/entities/skill.entity';
import { UUID } from 'node:crypto';

export abstract class SkillServiceContract {
  abstract findByIds(ids: UUID[]): Promise<SkillEntity[]>;
}
