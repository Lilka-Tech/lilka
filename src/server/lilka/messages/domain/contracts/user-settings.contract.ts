import type { Result } from '@/server/shared/types/result-helper.type';
import type { UserSettingsSnapshot } from '../dtos/messages.dto';

export abstract class UserSettingsContract {
  abstract getOrCreateDefault(): Promise<Result<UserSettingsSnapshot>>;
}
