import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import type { AppearanceWorkspacePreferencesInput } from '../dtos/appearance.dto';
import type { AppearancePreferenceEntity } from '../entities/appearance-preference.entity';
import { AppearanceRepository } from '../repositories/appearance.repository';

@Injectable()
export class UpdateWorkspacePreferencesUseCase {
  constructor(
    private readonly repository: AppearanceRepository,
    private readonly logger: PinoLogger,
  ) {}

  async execute(data: Partial<AppearanceWorkspacePreferencesInput>): Promise<AppearancePreferenceEntity> {
    this.logger.info('updateWorkspacePreferencesUseCase input={}');
    const preferences = await this.repository.getOrCreatePreferences();
    Object.assign(preferences, data);
    const result = await this.repository.savePreferences(preferences);
    this.logger.info('updateWorkspacePreferencesUseCase completed');
    return result;
  }
}
