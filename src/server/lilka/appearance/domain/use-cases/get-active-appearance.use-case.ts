import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import type { AppearanceActiveResult } from '../dtos/appearance.dto';
import { AppearanceRepository } from '../repositories/appearance.repository';

@Injectable()
export class GetActiveAppearanceUseCase {
  constructor(
    private readonly repository: AppearanceRepository,
    private readonly logger: PinoLogger,
  ) {}

  async execute(): Promise<AppearanceActiveResult> {
    this.logger.info('getActiveAppearanceUseCase input={}');
    const preferences = await this.repository.getOrCreatePreferences();
    const theme = preferences.activeThemeId ? await this.repository.findThemeById(preferences.activeThemeId) : null;
    const iconTheme = preferences.activeIconThemeId ? await this.repository.findIconThemeById(preferences.activeIconThemeId) : null;
    this.logger.info('getActiveAppearanceUseCase completed');
    return { preferences, theme, iconTheme };
  }
}
