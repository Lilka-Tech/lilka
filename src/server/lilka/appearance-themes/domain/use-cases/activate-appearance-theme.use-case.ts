import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { UUID } from '@/server/shared/types/uuid';
import { AppearanceThemeEntity } from '../entities/appearance-theme.entity';
import { AppearanceThemeRepository } from '../repositories/appearance-theme.repository';

@Injectable()
export class ActivateAppearanceThemeUseCase {
  constructor(
    private readonly themeRepository: AppearanceThemeRepository,
    @InjectPinoLogger(ActivateAppearanceThemeUseCase.name)
    private readonly logger: PinoLogger,
  ) {}

  async execute(id: UUID): Promise<AppearanceThemeEntity> {
    this.logger.info(`Activating appearance theme with id ${id}`);

    await this.themeRepository.deactivateAllAppearanceThemes();

    const activatedTheme = await this.themeRepository.updateAppearanceTheme(id, { isActive: true });

    this.logger.info(`Appearance theme activated with id ${activatedTheme.id}`);

    return activatedTheme;
  }
}
