import { Injectable } from '@nestjs/common';
import type { UUID } from '@/server/shared/types/uuid';
import { AppearanceThemeEntity } from '../../domain/entities/appearance-theme.entity';
import { AppearanceThemeRepository } from '../../domain/repositories/appearance-theme.repository';
import { ClaudeCodeDarkAppearanceThemeData } from './claude-code-dark-appearance-theme.data';
import { ClaudeCodeLightAppearanceThemeData } from './claude-code-light-appearance-theme.data';
import { DefaultAppearanceThemeData } from './default-appearance-theme.data';
import { SolarizedAppearanceThemeData } from './lilka-dark-appearance-theme.data';
import { LilkaDarkAppearanceThemeData } from './lilka-dark-theme.data';
import { LilkaLightAppearanceThemeData } from './lilka-light-appearance-theme.data';
import { LilkaMediumLightAppearanceThemeData } from './lilka-medium-light-appearance-theme.data';

type SeededThemeData = {
  readonly name: string;
  create: () => Partial<AppearanceThemeEntity>;
};

@Injectable()
export class AppearanceThemeSeed {
  constructor(
    private readonly themeRepository: AppearanceThemeRepository,
    private readonly defaultThemeData: DefaultAppearanceThemeData,
    private readonly lilkaDarkThemeData: LilkaDarkAppearanceThemeData,
    private readonly solarizedThemeData: SolarizedAppearanceThemeData,
    private readonly lightThemeData: LilkaLightAppearanceThemeData,
    private readonly mediumLightThemeData: LilkaMediumLightAppearanceThemeData,
    private readonly claudeCodeDarkThemeData: ClaudeCodeDarkAppearanceThemeData,
    private readonly claudeCodeLightThemeData: ClaudeCodeLightAppearanceThemeData,
  ) {}

  async runPostListenBootstrap(): Promise<void> {
    const defaultTheme = await this.upsertTheme(this.defaultThemeData);
    await this.upsertTheme(this.lilkaDarkThemeData);
    await this.upsertTheme(this.solarizedThemeData);
    await this.upsertTheme(this.lightThemeData);
    await this.upsertTheme(this.mediumLightThemeData);
    await this.upsertTheme(this.claudeCodeDarkThemeData);
    await this.upsertTheme(this.claudeCodeLightThemeData);
    await this.activateDefaultWhenNoThemeIsActive(defaultTheme.id);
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

  private async activateDefaultWhenNoThemeIsActive(defaultThemeId: UUID): Promise<void> {
    const themes = await this.themeRepository.listAppearanceThemes();
    if (themes.some((theme) => theme.isActive)) return;

    await this.themeRepository.deactivateAllAppearanceThemes();
    await this.themeRepository.updateAppearanceTheme(defaultThemeId, { isActive: true });
  }
}
