import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { AppearanceThemeEntity } from '../entities/appearance-theme.entity';
import { AppearanceThemeRepository } from '../repositories/appearance-theme.repository';

@Injectable()
export class QueryAppearanceThemesUseCase {
  constructor(
    private readonly themeRepository: AppearanceThemeRepository,
    @InjectPinoLogger(QueryAppearanceThemesUseCase.name)
    private readonly logger: PinoLogger,
  ) {}

  async execute(): Promise<AppearanceThemeEntity[]> {
    this.logger.info('Querying appearance themes');

    const themes = await this.themeRepository.listAppearanceThemes();

    this.logger.info(`Appearance themes queried count=${themes.length}`);

    return themes;
  }
}
