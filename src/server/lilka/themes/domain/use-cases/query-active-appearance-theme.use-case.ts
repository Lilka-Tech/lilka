import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { AppearanceThemeEntity } from '../entities/appearance-theme.entity';
import { AppearanceThemeRepository } from '../repositories/appearance-theme.repository';

@Injectable()
export class QueryActiveAppearanceThemeUseCase {
  constructor(
    private readonly themeRepository: AppearanceThemeRepository,
    @InjectPinoLogger(QueryActiveAppearanceThemeUseCase.name)
    private readonly logger: PinoLogger,
  ) {}

  async execute(): Promise<AppearanceThemeEntity> {
    this.logger.info('Querying active appearance theme');

    const theme = await this.themeRepository.findActiveAppearanceTheme();

    if (!theme) throw new NotFoundException('Active appearance theme not found');

    this.logger.info(`Active appearance theme queried id=${theme.id}`);

    return theme;
  }
}
