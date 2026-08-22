import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { UserSettingsEntity } from '@/server/lilka/user-settings/domain/entities/user-settings.entity';
import { GetOrCreateDefaultUserSettingsUseCase } from '@/server/lilka/user-settings/domain/use-cases/get-or-create-default-user-settings.use-case';
import { UserSettingsContract } from '../../domain/contracts/user-settings.contract';

@Injectable()
export class UserSettingsAdapter implements UserSettingsContract {
  constructor(
    @InjectPinoLogger(UserSettingsAdapter.name)
    private readonly logger: PinoLogger,
    private readonly getOrCreateDefaultUserSettingsUseCase: GetOrCreateDefaultUserSettingsUseCase,
  ) {}

  async getOrCreateDefault(): Promise<UserSettingsEntity> {
    this.logger.debug(`input=default`);
    try {
      const settings = await this.getOrCreateDefaultUserSettingsUseCase.execute();
      this.logger.debug(`completed`);
      return settings;
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      this.logger.error(`error=${error.message}`);
      throw error;
    }
  }
}
