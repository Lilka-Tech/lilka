import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import type { UserSettingsEntity } from '../entities/user-settings.entity';
import { UserSettingsRepository } from '../repositories/user-settings.repository';
import { GetUserSettingsByIdUseCase } from './get-user-settings-by-id.use-case';

export interface UserSettingsUpdateData {
  id: string;
  toolExecutionMode?: 'auto' | 'manual';
  enableStreaming?: boolean;
  defaultTemperature?: number;
  defaultMaxTokens?: number;
  defaultTopP?: number;
  defaultPresencePenalty?: number;
  defaultFrequencyPenalty?: number;
  defaultTimeout?: number;
}

@Injectable()
export class UpdateUserSettingsUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly userSettingsRepository: UserSettingsRepository,
    private readonly getUserSettingsByIdUseCase: GetUserSettingsByIdUseCase,
  ) {
    this.logger.setContext(UpdateUserSettingsUseCase.name);
  }

  async execute(data: UserSettingsUpdateData): Promise<UserSettingsEntity | null> {
    const { id, ...payload } = data;
    this.logger.info(`Updating user settings: ${id}`);
    await this.userSettingsRepository.updateSettings(id, payload);
    return this.getUserSettingsByIdUseCase.execute(id);
  }
}
