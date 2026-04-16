import type { Result } from '@/server/shared/types/result-helper.type';
import type { UserProfileEntity } from '../entities/user-profile.entity';
import type { LinkProfileInput } from '../types/link-profile-input.type';

export abstract class UserProfileServiceContract {
  abstract getOrCreateProfile(): Promise<Result<UserProfileEntity>>;
  abstract linkProfile(data: LinkProfileInput): Promise<Result<UserProfileEntity>>;
  abstract unlinkProfile(): Promise<Result<UserProfileEntity>>;
}
