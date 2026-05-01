import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import type { AppearanceIconThemeEntity } from '../entities/appearance-icon-theme.entity';
import { AppearanceRepository } from '../repositories/appearance.repository';

@Injectable()
export class ListIconThemesUseCase {
  constructor(
    private readonly repository: AppearanceRepository,
    private readonly logger: PinoLogger,
  ) {}

  async execute(): Promise<AppearanceIconThemeEntity[]> {
    this.logger.info('listIconThemesUseCase input={}');
    const result = await this.repository.listIconThemes();
    this.logger.info(`listIconThemesUseCase completed count=${result.length}`);
    return result;
  }
}
