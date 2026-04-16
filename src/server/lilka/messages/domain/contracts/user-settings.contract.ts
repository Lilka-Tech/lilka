import { UserSettingsEntity } from '@/server/lilka/user-settings/domain/entities/user-settings.entity';
import type { Result } from '@/server/shared/types/result-helper.type';

export abstract class UserSettingsContract {
  abstract getOrCreateDefault(): Promise<Result<UserSettingsEntity>>;
}
