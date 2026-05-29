import { SkillEntity } from '@/server/lilka/skills/domain/entities/skill.entity';
import type { UUID } from '@/server/shared/types/uuid';

export abstract class SkillServiceContract {
  abstract findByIds(ids: UUID[]): Promise<SkillEntity[]>;
}
