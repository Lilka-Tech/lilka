import { Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import type { UUID } from '@/server/shared/types/uuid';
import { AppearanceThemeEntity } from '../../domain/entities/appearance-theme.entity';
import { AppearanceThemeRepository } from '../../domain/repositories/appearance-theme.repository';
import { DefaultAppearanceThemeData } from './default-appearance-theme.data';
import { LilkaDarkAppearanceThemeData } from './lilka-dark-appearance-theme.data';

type SeededThemeData = {
  readonly name: string;
  create: () => Partial<AppearanceThemeEntity>;
};

@Injectable()
export class AppearanceThemeSeed implements OnApplicationBootstrap {
  constructor(
    private readonly themeRepository: AppearanceThemeRepository,
    private readonly defaultThemeData: DefaultAppearanceThemeData,
    private readonly darkThemeData: LilkaDarkAppearanceThemeData,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    const defaultTheme = await this.upsertTheme(this.defaultThemeData);
    await this.upsertTheme(this.darkThemeData);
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
