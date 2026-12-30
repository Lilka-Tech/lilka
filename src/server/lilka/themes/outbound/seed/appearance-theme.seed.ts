import { Injectable } from '@nestjs/common';
import type { UUID } from '@/server/shared/types/uuid';
import { AppearanceThemeEntity } from '../../domain/entities/appearance-theme.entity';
import { AppearanceThemeRepository } from '../../domain/repositories/appearance-theme.repository';
import { DefaultAppearanceThemeData } from './default-appearance-theme.data';
import { LilkaDarkAppearanceThemeData } from './lilka-dark-theme.data';

type SeededThemeData = {
  readonly name: string;
  create: () => Partial<AppearanceThemeEntity>;
};

const RETIRED_BUILTIN_THEME_NAMES = new Set<string>(['Solarized', 'Lilka Light', 'Lilka Medium Light', 'Claude Code Dark', 'Claude Code Light']);

@Injectable()
export class AppearanceThemeSeed {
  constructor(
    private readonly themeRepository: AppearanceThemeRepository,
    private readonly defaultThemeData: DefaultAppearanceThemeData,
    private readonly lilkaDarkThemeData: LilkaDarkAppearanceThemeData,
  ) {}

  async runPostListenBootstrap(): Promise<void> {
    await this.upsertTheme(this.defaultThemeData);
    const lilkaDarkTheme = await this.upsertTheme(this.lilkaDarkThemeData);
    await this.removeRetiredBuiltinThemes();
    await this.activateDefaultWhenNoThemeIsActive(lilkaDarkTheme.id);
  }

  private async upsertTheme(themeData: SeededThemeData): Promise<AppearanceThemeEntity> {
    const existingTheme = await this.themeRepository.findAppearanceThemeByName(themeData.name);
    if (existingTheme) {
      return this.themeRepository.updateAppearanceTheme(existingTheme.id, {
        ...themeData.create(),
        isActive: existingTheme.isActive,
      });
    }
    return this.themeRepository.createAppearanceTheme({ ...themeData.create(), isActive: false });
  }

  private async removeRetiredBuiltinThemes(): Promise<void> {
    const themes = await this.themeRepository.listAppearanceThemes();
    for (const theme of themes) {
      if (theme.marketplaceId === null && RETIRED_BUILTIN_THEME_NAMES.has(theme.name)) {
        await this.themeRepository.deleteAppearanceTheme(theme.id);
      }
    }
  }

  private async activateDefaultWhenNoThemeIsActive(defaultThemeId: UUID): Promise<void> {
    const themes = await this.themeRepository.listAppearanceThemes();
    if (themes.some((theme) => theme.isActive)) return;

    await this.themeRepository.deactivateAllAppearanceThemes();
    await this.themeRepository.updateAppearanceTheme(defaultThemeId, { isActive: true });
  }
}
