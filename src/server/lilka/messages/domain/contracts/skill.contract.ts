import type { Result } from '@/server/shared/types/result-helper.type';
import type { SkillSnapshot } from '../dtos/messages.dto';

export abstract class SkillContract {
  abstract querySkills(): Promise<Result<SkillSnapshot[]>>;
}
