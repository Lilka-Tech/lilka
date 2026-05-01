import { Injectable, NotFoundException } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import type { AppearanceThemeInput } from '../dtos/appearance.dto';
import type { AppearanceThemeEntity } from '../entities/appearance-theme.entity';
import { AppearanceRepository } from '../repositories/appearance.repository';
import { ApplyThemeUseCase } from './apply-theme.use-case';

@Injectable()
export class UpdateThemeUseCase {
  constructor(
    private readonly repository: AppearanceRepository,
    private readonly applyThemeUseCase: ApplyThemeUseCase,
    private readonly logger: PinoLogger,
  ) {}

  async execute(data: Partial<AppearanceThemeInput> & { id: string; sourceListingId?: string | null; apply?: boolean }): Promise<AppearanceThemeEntity> {
    this.logger.info(`updateThemeUseCase input=${data.id}`);
    const theme = await this.repository.findThemeById(data.id);
    if (!theme) throw new NotFoundException('Theme not found');
    Object.assign(theme, {
      name: data.name ?? theme.name,
      description: data.description ?? theme.description,
      semver: data.semver ?? theme.semver,
      modeHint: data.modeHint ?? theme.modeHint,
      tokens: data.tokens ?? theme.tokens,
      preview: data.preview ?? theme.preview,
      sourceListingId: data.sourceListingId ?? theme.sourceListingId,
    });
    const saved = await this.repository.saveTheme(theme);
    if (data.apply) await this.applyThemeUseCase.execute(saved.id);
    this.logger.info(`updateThemeUseCase completed id=${saved.id}`);
    return saved;
  }
}
