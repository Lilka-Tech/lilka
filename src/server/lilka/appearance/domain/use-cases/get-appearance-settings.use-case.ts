import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import type { AppearanceSettings } from '@/server/shared/schemas/appearance-schemas';
import { AppearanceRepository } from '../repositories/appearance.repository';
import { AppearanceManifestService } from '../services/appearance-manifest.service';

@Injectable()
export class GetAppearanceSettingsUseCase {
  constructor(
    private readonly repository: AppearanceRepository,
    private readonly logger: PinoLogger,
  ) {}

  async execute(): Promise<AppearanceSettings> {
    this.logger.info('getAppearanceSettingsUseCase input={}');
    const preferences = await this.repository.getOrCreatePreferences();
    const result = AppearanceManifestService.preferencesToSettings(preferences);
    this.logger.info('getAppearanceSettingsUseCase completed');
    return result;
  }
}
