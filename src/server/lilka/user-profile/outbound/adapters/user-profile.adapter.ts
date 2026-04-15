import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { Result, ResultHelper } from '@/server/shared/helpers/result.helper';
import { UserProfileServiceContract } from '../../domain/contracts/user-profile-service.contract';
import type { UserProfileEntity } from '../../domain/entities/user-profile.entity';
import { UserProfileService } from '../../domain/services/user-profile.service';
import type { LinkProfileInput } from '../../domain/types/link-profile-input.type';

@Injectable()
export class UserProfileAdapter extends UserProfileServiceContract {
  constructor(
    private readonly logger: PinoLogger,
    private readonly userProfileService: UserProfileService,
  ) {
    super();
    this.logger.setContext(UserProfileAdapter.name);
  }

  async getOrCreateProfile(): Promise<Result<UserProfileEntity>> {
    this.logger.info('Fetching/Creating user profile via adapter');
    return ResultHelper.wrap(this.userProfileService.getOrCreateProfile());
  }

  async linkProfile(data: LinkProfileInput): Promise<Result<UserProfileEntity>> {
    this.logger.info(`Linking user profile via adapter: ${data.email}`);
    return ResultHelper.wrap(this.userProfileService.linkProfile(data));
  }

  async unlinkProfile(): Promise<Result<UserProfileEntity>> {
    this.logger.info('Unlinking user profile via adapter');
    return ResultHelper.wrap(this.userProfileService.unlinkProfile());
  }
}
