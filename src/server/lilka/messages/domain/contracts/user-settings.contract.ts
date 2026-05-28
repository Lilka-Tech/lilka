import type { UserSettingsEntity } from '@/server/lilka/user-settings/domain/entities/user-settings.entity';

export abstract class UserSettingsContract {
  abstract getOrCreateDefault(): Promise<UserSettingsEntity>;
}
