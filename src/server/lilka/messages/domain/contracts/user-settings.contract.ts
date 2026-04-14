import type { Result } from '@/server/shared/common/result.helper';

export abstract class UserSettingsContract {
  abstract getOrCreateDefault(): Promise<Result<any>>;
}
