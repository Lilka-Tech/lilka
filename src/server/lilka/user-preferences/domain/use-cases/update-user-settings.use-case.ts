import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { UserSettingsEntity } from '../entities/user-settings.entity';
import { UserSettingsRepository, type UserSettingsUpdateData } from '../repositories/user-settings.repository';
import { GetUserSettingsByIdUseCase } from './get-user-settings-by-id.use-case';

@Injectable()
export class UpdateUserSettingsUseCase {
  constructor(
    @InjectPinoLogger(UpdateUserSettingsUseCase.name)
    private readonly logger: PinoLogger,
    private readonly userSettingsRepository: UserSettingsRepository,
    private readonly getUserSettingsByIdUseCase: GetUserSettingsByIdUseCase,
  ) {}

  async execute(data: UserSettingsUpdateData): Promise<UserSettingsEntity | null> {
    const { id, ...payload } = data;
    this.logger.info(`Updating user settings: ${id}`);
    await this.userSettingsRepository.updateSettings(id, payload);
    const updated = await this.getUserSettingsByIdUseCase.execute(id);
    this.logger.info(`Completed updating user settings: ${id}`);
    return updated;
  }
}
