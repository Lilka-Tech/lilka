import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { UserSettingsServiceContract } from '@/server/lilka/user-settings/domain/contracts/user-settings-service.contract';
import type { Result } from '@/server/shared/types/result-helper.type';
import { UserSettingsContract } from '../../domain/contracts/user-settings.contract';
import type { UserSettingsSnapshot } from '../../domain/types/user-settings-snapshot.type';
import { UserSettingsSnapshotMapper } from '../mappers/user-settings-snapshot.mapper';

@Injectable()
export class UserSettingsAdapter implements UserSettingsContract {
  constructor(
    private readonly logger: PinoLogger,
    private readonly userSettingsService: UserSettingsServiceContract,
    private readonly userSettingsSnapshotMapper: UserSettingsSnapshotMapper,
  ) {}

  async getOrCreateDefault(): Promise<Result<UserSettingsSnapshot>> {
    this.logger.info(`input=default`);
    try {
      const [settings, error] = await this.userSettingsService.getOrCreateDefault();
      if (error || !settings) {
        this.logger.info(`completed (error)`);
        return [null, error ?? new Error('Failed to load user settings')];
      }
      this.logger.info(`completed`);
      return [this.userSettingsSnapshotMapper.toSnapshot(settings), null];
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      this.logger.error(`error=${error.message}`);
      return [null, error];
    }
  }
}
