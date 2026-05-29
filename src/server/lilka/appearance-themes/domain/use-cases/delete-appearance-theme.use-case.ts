import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { UUID } from '@/server/shared/types/uuid';
import { AppearanceThemeEntity } from '../entities/appearance-theme.entity';
import { AppearanceThemeRepository } from '../repositories/appearance-theme.repository';

@Injectable()
export class DeleteAppearanceThemeUseCase {
  constructor(
    private readonly themeRepository: AppearanceThemeRepository,
    @InjectPinoLogger(DeleteAppearanceThemeUseCase.name)
    private readonly logger: PinoLogger,
  ) {}

  async execute(id: UUID): Promise<void> {
    this.logger.info(`Deleting appearance theme with id ${id}`);

    const theme = await this.themeRepository.findAppearanceThemeById(id);

    this.ensureThemeCanBeDeleted(theme.name);

    await this.themeRepository.deleteAppearanceTheme(id);

    await this.activateDefaultIfNeeded(theme.isActive);

    this.logger.info('Appearance theme delete completed');
  }

  private ensureThemeCanBeDeleted(name: string): void {
    if (name === AppearanceThemeEntity.DEFAULT_NAME) throw new BadRequestException('Default appearance theme cannot be deleted');
  }

  private async activateDefaultIfNeeded(deletedThemeWasActive: boolean): Promise<void> {
    if (!deletedThemeWasActive) return;

    const defaultTheme = await this.themeRepository.findAppearanceThemeByName(AppearanceThemeEntity.DEFAULT_NAME);

    if (!defaultTheme) return;

    await this.themeRepository.deactivateAllAppearanceThemes();

    await this.themeRepository.updateAppearanceTheme(defaultTheme.id, { isActive: true });
  }
}
