import type { Result } from '@/server/shared/types/result-helper.type';
import type { LinkProfileInput } from '../dtos/user-profile.dto';
import type { UserProfileEntity } from '../entities/user-profile.entity';

export abstract class UserProfileServiceContract {
  abstract getOrCreateProfile(): Promise<Result<UserProfileEntity>>;
  abstract linkProfile(data: LinkProfileInput): Promise<Result<UserProfileEntity>>;
  abstract unlinkProfile(): Promise<Result<UserProfileEntity>>;
}
