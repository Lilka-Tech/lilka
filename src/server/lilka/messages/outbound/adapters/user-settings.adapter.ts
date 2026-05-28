import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { UserSettingsServiceContract } from '@/server/lilka/user-settings/domain/contracts/user-settings-service.contract';
import type { UserSettingsEntity } from '@/server/lilka/user-settings/domain/entities/user-settings.entity';
import { UserSettingsContract } from '../../domain/contracts/user-settings.contract';

@Injectable()
export class UserSettingsAdapter implements UserSettingsContract {
  constructor(
    private readonly logger: PinoLogger,
    private readonly userSettingsService: UserSettingsServiceContract,
  ) {}

  async getOrCreateDefault(): Promise<UserSettingsEntity> {
    this.logger.info(`input=default`);
    try {
      const [settings, error] = await this.userSettingsService.getOrCreateDefault();
      if (error || !settings) {
        this.logger.info(`completed (error)`);
        throw error ?? new Error('Failed to load user settings');
      }
      this.logger.info(`completed`);
      return settings;
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      this.logger.error(`error=${error.message}`);
      throw error;
    }
  }
}
