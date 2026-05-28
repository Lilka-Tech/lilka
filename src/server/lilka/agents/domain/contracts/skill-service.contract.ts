import type { UUID } from 'node:crypto';
import { SkillEntity } from '@/server/lilka/skills/domain/entities/skill.entity';

export abstract class SkillServiceContract {
  abstract findByIds(ids: UUID[]): Promise<SkillEntity[]>;
}
