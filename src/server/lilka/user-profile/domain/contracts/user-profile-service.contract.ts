import type { Result } from '@/server/shared/helpers/result.helper';
import type { UserProfileEntity } from '../entities/user-profile.entity';
import type { LinkProfileInput } from '../types/link-profile-input.type';

export abstract class UserProfileServiceContract {
  abstract getOrCreateProfile(): Promise<Result<UserProfileEntity>>;
  abstract linkProfile(data: LinkProfileInput): Promise<Result<UserProfileEntity>>;
  abstract unlinkProfile(): Promise<Result<UserProfileEntity>>;
}
