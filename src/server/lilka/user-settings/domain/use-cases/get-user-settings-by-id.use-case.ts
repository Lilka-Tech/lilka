import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import type { UserSettingsEntity } from '../entities/user-settings.entity';
import { UserSettingsRepository } from '../repositories/user-settings.repository';

@Injectable()
export class GetUserSettingsByIdUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly userSettingsRepository: UserSettingsRepository,
  ) {
    this.logger.setContext(GetUserSettingsByIdUseCase.name);
  }

  async execute(id: string): Promise<UserSettingsEntity> {
    this.logger.info(`Fetching user settings by id: ${id}`);
    return this.userSettingsRepository.findByIdWithPreferencesOrFail(id);
  }
}
