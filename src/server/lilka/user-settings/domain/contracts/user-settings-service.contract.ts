import type { Result } from '@/server/shared/types/result-helper.type';
import type { UserSettingsEntity } from '../entities/user-settings.entity';

export abstract class UserSettingsServiceContract {
  abstract getOrCreateDefault(): Promise<Result<UserSettingsEntity>>;
}
