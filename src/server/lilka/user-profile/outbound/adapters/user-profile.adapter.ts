import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { ResultHelper } from '@/server/shared/helpers/result.helper';
import type { Result } from '@/server/shared/types/result-helper.type';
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
  }

  async getOrCreateProfile(): Promise<Result<UserProfileEntity>> {
    this.logger.info('Fetching/creating user profile');
    return ResultHelper.wrap(this.userProfileService.getOrCreateProfile());
  }

  async linkProfile(data: LinkProfileInput): Promise<Result<UserProfileEntity>> {
    this.logger.info({ email: data.email }, 'Linking user profile');
    return ResultHelper.wrap(this.userProfileService.linkProfile(data));
  }

  async unlinkProfile(): Promise<Result<UserProfileEntity>> {
    this.logger.info('Unlinking user profile');
    return ResultHelper.wrap(this.userProfileService.unlinkProfile());
  }
}
