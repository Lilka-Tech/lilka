import { Inject, Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { UserSettingsServiceContract } from '@/server/lilka/user-settings/domain/contracts/user-settings-service.contract';
import { UserSettingsEntity } from '@/server/lilka/user-settings/domain/entities/user-settings.entity';
import type { Result } from '@/server/shared/types/result-helper.type';
import { UserSettingsContract } from '../../domain/contracts/user-settings.contract';

@Injectable()
export class UserSettingsAdapter extends UserSettingsContract {
  constructor(
    private readonly logger: PinoLogger,
    @Inject(UserSettingsServiceContract)
    private readonly userSettingsService: UserSettingsServiceContract,
  ) {
    super();
  }

  async getOrCreateDefault(): Promise<Result<UserSettingsEntity>> {
    this.logger.info(`input=default`);
    try {
      const result = await this.userSettingsService.getOrCreateDefault();
      this.logger.info(`completed`);
      return result;
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      this.logger.error(`error=${error.message}`);
      return [null, error];
    }
  }
}
