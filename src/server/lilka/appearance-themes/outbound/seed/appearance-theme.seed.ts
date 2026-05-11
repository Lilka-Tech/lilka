import { Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import { AppearanceThemeRepository } from '../../domain/repositories/appearance-theme.repository';
import { DefaultAppearanceThemeData } from './default-appearance-theme.data';
import { UUID } from 'node:crypto';
import { AppearanceThemeEntity } from '../../domain/entities/appearance-theme.entity';

@Injectable()
export class AppearanceThemeSeed implements OnApplicationBootstrap {
  constructor(
    private readonly themeRepository: AppearanceThemeRepository,
    private readonly defaultThemeData: DefaultAppearanceThemeData,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    const defaultTheme = await this.upsertDefaultTheme();
    await this.activateDefaultWhenNoThemeIsActive(defaultTheme.id);
  }

  private async upsertDefaultTheme(): Promise<AppearanceThemeEntity> {
    const existingTheme = await this.findDefaultAppearanceTheme();
    return existingTheme
      ? this.updateDefaultAppearanceTheme(existingTheme.id, existingTheme.isActive)
      : this.createDefaultAppearanceTheme();
  }

  private async activateDefaultWhenNoThemeIsActive(defaultThemeId: UUID): Promise<void> {
    const activeTheme = await this.themeRepository.findActiveAppearanceTheme();

    if (activeTheme) return;

    await this.themeRepository.deactivateAllAppearanceThemes();
    await this.themeRepository.updateAppearanceTheme(defaultThemeId, { isActive: true });
  }

  private findDefaultAppearanceTheme(): Promise<AppearanceThemeEntity | null> {
    return this.themeRepository.findAppearanceThemeByName(this.defaultThemeData.name);
  }

  private createDefaultAppearanceTheme() {
    return this.themeRepository.createAppearanceTheme({ ...this.defaultThemeData.create(), isActive: false });
  }

  private updateDefaultAppearanceTheme(id: UUID, isActive: boolean) {
    return this.themeRepository.updateAppearanceTheme(id, { ...this.defaultThemeData.create(), isActive });
  }
}
