import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import type { AppearanceThemeEntity } from '../entities/appearance-theme.entity';
import { AppearanceRepository } from '../repositories/appearance.repository';

@Injectable()
export class ListThemesUseCase {
  constructor(
    private readonly repository: AppearanceRepository,
    private readonly logger: PinoLogger,
  ) {}

  async execute(): Promise<AppearanceThemeEntity[]> {
    this.logger.info('listThemesUseCase input={}');
    const result = await this.repository.listThemes();
    this.logger.info(`listThemesUseCase completed count=${result.length}`);
    return result;
  }
}
