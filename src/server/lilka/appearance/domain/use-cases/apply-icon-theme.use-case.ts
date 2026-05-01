import { Injectable, NotFoundException } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import type { AppearancePreferenceEntity } from '../entities/appearance-preference.entity';
import { AppearanceRepository } from '../repositories/appearance.repository';
import { ListAvailableIconThemesUseCase } from './list-available-icon-themes.use-case';

@Injectable()
export class ApplyIconThemeUseCase {
  constructor(
    private readonly repository: AppearanceRepository,
    private readonly listAvailableIconThemesUseCase: ListAvailableIconThemesUseCase,
    private readonly logger: PinoLogger,
  ) {}

  async execute(id: string): Promise<AppearancePreferenceEntity> {
    this.logger.info(`applyIconThemeUseCase input=${id}`);
    const iconTheme = await this.repository.findIconThemeById(id);
    const availableTheme = iconTheme ?? (await this.findIconThemeManifest(id));
    if (!availableTheme) throw new NotFoundException('Icon theme not found');
    const preferences = await this.repository.getOrCreatePreferences();
    preferences.activeIconThemeId = iconTheme ? id : null;
    preferences.defaultIconThemeId = id;
    preferences.codeIconThemeId = id;
    preferences.coworkIconThemeId = id;
    const result = await this.repository.savePreferences(preferences);
    this.logger.info(`applyIconThemeUseCase completed id=${id}`);
    return result;
  }

  private async findIconThemeManifest(id: string) {
    const themes = await this.listAvailableIconThemesUseCase.execute();
    return themes.find((theme) => theme.id === id) ?? null;
  }
}
