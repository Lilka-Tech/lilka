import { Injectable, NotFoundException } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import type { AppearanceThemeInput } from '../dtos/appearance.dto';
import { AppearanceRepository } from '../repositories/appearance.repository';

@Injectable()
export class ExportThemeUseCase {
  constructor(
    private readonly repository: AppearanceRepository,
    private readonly logger: PinoLogger,
  ) {}

  async execute(id: string): Promise<AppearanceThemeInput> {
    this.logger.info(`exportThemeUseCase input=${id}`);
    const theme = await this.repository.findThemeById(id);
    if (!theme) throw new NotFoundException('Theme not found');
    const result = {
      manifestVersion: '1.0' as const,
      type: 'theme' as const,
      name: theme.name,
      description: theme.description,
      semver: theme.semver,
      modeHint: theme.modeHint,
      tokens: theme.tokens,
      preview: theme.preview ?? undefined,
    };
    this.logger.info(`exportThemeUseCase completed id=${id}`);
    return result;
  }
}
