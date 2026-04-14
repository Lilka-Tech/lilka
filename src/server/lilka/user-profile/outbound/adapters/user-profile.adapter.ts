import { Injectable, Logger } from '@nestjs/common';
import { Result, ResultHelper } from '@/server/shared/common/result.helper';
import { UserProfileServiceContract } from '../../domain/contracts/user-profile-service.contract';
import type { UserProfileEntity } from '../../domain/entities/user-profile.entity';
import { UserProfileService } from '../../domain/services/user-profile.service';
import type { LinkProfileInput } from '../../domain/types/link-profile-input.type';

@Injectable()
export class UserProfileAdapter extends UserProfileServiceContract {
  private readonly logger = new Logger(UserProfileAdapter.name);

  constructor(private readonly userProfileService: UserProfileService) {
    super();
  }

  async getOrCreateProfile(): Promise<Result<UserProfileEntity>> {
    this.logger.log('Fetching/Creating user profile via adapter');
    return ResultHelper.wrap(this.userProfileService.getOrCreateProfile());
  }

  async linkProfile(data: LinkProfileInput): Promise<Result<UserProfileEntity>> {
    this.logger.log(`Linking user profile via adapter: ${data.email}`);
    return ResultHelper.wrap(this.userProfileService.linkProfile(data));
  }

  async unlinkProfile(): Promise<Result<UserProfileEntity>> {
    this.logger.log('Unlinking user profile via adapter');
    return ResultHelper.wrap(this.userProfileService.unlinkProfile());
  }
}
