import type { Result } from '@/server/shared/helpers/result.helper';

export abstract class UserSettingsContract {
  abstract getOrCreateDefault(): Promise<Result<any>>;
}
