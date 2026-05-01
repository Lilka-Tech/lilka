import { Injectable, NotFoundException } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import type { AppearancePreferenceEntity } from '../entities/appearance-preference.entity';
import { AppearanceRepository } from '../repositories/appearance.repository';
import { ListAvailableColorThemesUseCase } from './list-available-color-themes.use-case';

@Injectable()
export class ApplyThemeUseCase {
  constructor(
    private readonly repository: AppearanceRepository,
    private readonly listAvailableColorThemesUseCase: ListAvailableColorThemesUseCase,
    private readonly logger: PinoLogger,
  ) {}

  async execute(id: string): Promise<AppearancePreferenceEntity> {
    this.logger.info(`applyThemeUseCase input=${id}`);
    const theme = await this.repository.findThemeById(id);
    const availableTheme = theme ?? (await this.findColorThemeManifest(id));
    if (!availableTheme) throw new NotFoundException('Theme not found');
    const preferences = await this.repository.getOrCreatePreferences();
    preferences.activeThemeId = theme ? id : null;
    preferences.colorThemeId = id;
    const result = await this.repository.savePreferences(preferences);
    this.logger.info(`applyThemeUseCase completed id=${id}`);
    return result;
  }

  private async findColorThemeManifest(id: string) {
    const themes = await this.listAvailableColorThemesUseCase.execute();
    return themes.find((theme) => theme.id === id) ?? null;
  }
}
