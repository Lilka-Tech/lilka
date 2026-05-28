import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import type { Result } from '@/server/shared/types/result-helper.type';
import { UserProfileServiceContract } from '../../domain/contracts/user-profile-service.contract';
import type { LinkProfileInput } from '../../domain/dtos/user-profile.dto';
import type { UserProfileEntity } from '../../domain/entities/user-profile.entity';
import { UserProfileService } from '../../domain/services/user-profile.service';

@Injectable()
export class UserProfileAdapter implements UserProfileServiceContract {
  constructor(
    private readonly logger: PinoLogger,
    private readonly userProfileService: UserProfileService,
  ) {}

  async getOrCreateProfile(): Promise<Result<UserProfileEntity>> {
    this.logger.info('Fetching/creating user profile');
    return this.wrap(this.userProfileService.getOrCreateProfile());
  }

  async linkProfile(data: LinkProfileInput): Promise<Result<UserProfileEntity>> {
    this.logger.info({ email: data.email }, 'Linking user profile');
    return this.wrap(this.userProfileService.linkProfile(data));
  }

  async unlinkProfile(): Promise<Result<UserProfileEntity>> {
    this.logger.info('Unlinking user profile');
    return this.wrap(this.userProfileService.unlinkProfile());
  }

  private async wrap<T>(promise: Promise<T>): Promise<Result<T>> {
    try {
      return [await promise, null];
    } catch (error) {
      return [null, error instanceof Error ? error : new Error(String(error))];
    }
  }
}
