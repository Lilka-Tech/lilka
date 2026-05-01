import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { BUILTIN_ICON_THEME_ID } from '@/server/shared/schemas/appearance-schemas';
import { AppearanceRepository } from '../repositories/appearance.repository';

@Injectable()
export class DeleteIconThemeUseCase {
  constructor(
    private readonly repository: AppearanceRepository,
    private readonly logger: PinoLogger,
  ) {}

  async execute(id: string): Promise<{ success: boolean }> {
    this.logger.info(`deleteIconThemeUseCase input=${id}`);
    const preferences = await this.repository.getOrCreatePreferences();
    if (preferences.activeIconThemeId === id) {
      preferences.activeIconThemeId = null;
      preferences.defaultIconThemeId = BUILTIN_ICON_THEME_ID;
      preferences.codeIconThemeId = preferences.codeIconThemeId === id ? null : preferences.codeIconThemeId;
      preferences.coworkIconThemeId = preferences.coworkIconThemeId === id ? null : preferences.coworkIconThemeId;
      await this.repository.savePreferences(preferences);
    }
    const result = { success: await this.repository.deleteIconTheme(id) };
    this.logger.info(`deleteIconThemeUseCase completed success=${result.success}`);
    return result;
  }
}
