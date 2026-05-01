import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { BUILTIN_COLOR_THEME_ID } from '@/server/shared/schemas/appearance-schemas';
import { AppearanceRepository } from '../repositories/appearance.repository';

@Injectable()
export class DeleteThemeUseCase {
  constructor(
    private readonly repository: AppearanceRepository,
    private readonly logger: PinoLogger,
  ) {}

  async execute(id: string): Promise<{ success: boolean }> {
    this.logger.info(`deleteThemeUseCase input=${id}`);
    const preferences = await this.repository.getOrCreatePreferences();
    if (preferences.activeThemeId === id) {
      preferences.activeThemeId = null;
      preferences.colorThemeId = BUILTIN_COLOR_THEME_ID;
      await this.repository.savePreferences(preferences);
    }
    const result = { success: await this.repository.deleteTheme(id) };
    this.logger.info(`deleteThemeUseCase completed success=${result.success}`);
    return result;
  }
}
