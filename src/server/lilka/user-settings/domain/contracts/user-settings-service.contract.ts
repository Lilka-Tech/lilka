import type { Result } from '@/server/shared/helpers/result.helper';
import type { ModelPreferenceEntity } from '../entities/model-preference.entity';
import type { UserSettingsEntity } from '../entities/user-settings.entity';

export abstract class UserSettingsServiceContract {
  abstract getOrCreateDefault(): Promise<Result<UserSettingsEntity>>;
  abstract findById(id: string): Promise<Result<UserSettingsEntity>>;
  abstract update(
    id: string,
    data: Partial<UserSettingsEntity>,
  ): Promise<Result<UserSettingsEntity>>;
  abstract addPreference(data: any): Promise<Result<ModelPreferenceEntity>>;
  abstract removePreference(id: string): Promise<Result<boolean>>;
}
