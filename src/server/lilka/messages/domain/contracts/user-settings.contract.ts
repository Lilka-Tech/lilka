import type { Result } from '@/server/shared/types/result-helper.type';
import type { UserSettingsSnapshot } from '../types/user-settings-snapshot.type';

export abstract class UserSettingsContract {
  abstract getOrCreateDefault(): Promise<Result<UserSettingsSnapshot>>;
}
