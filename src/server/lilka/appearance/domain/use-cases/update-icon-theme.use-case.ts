import { Injectable, NotFoundException } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import type { AppearanceIconThemeInput } from '../dtos/appearance.dto';
import type { AppearanceIconThemeEntity } from '../entities/appearance-icon-theme.entity';
import { AppearanceRepository } from '../repositories/appearance.repository';
import { AppearanceIconThemeSafetyService } from '../services/appearance-icon-theme-safety.service';
import { ApplyIconThemeUseCase } from './apply-icon-theme.use-case';

@Injectable()
export class UpdateIconThemeUseCase {
  constructor(
    private readonly repository: AppearanceRepository,
    private readonly iconThemeSafety: AppearanceIconThemeSafetyService,
    private readonly applyIconThemeUseCase: ApplyIconThemeUseCase,
    private readonly logger: PinoLogger,
  ) {}

  async execute(
    data: Partial<AppearanceIconThemeInput> & { id: string; sourceListingId?: string | null; apply?: boolean },
  ): Promise<AppearanceIconThemeEntity> {
    this.logger.info(`updateIconThemeUseCase input=${data.id}`);
    const iconTheme = await this.repository.findIconThemeById(data.id);
    if (!iconTheme) throw new NotFoundException('Icon theme not found');
    if (data.definition !== undefined) this.iconThemeSafety.assertSafeInlineIconThemeDefinition(data.definition);
    Object.assign(iconTheme, {
      name: data.name ?? iconTheme.name,
      description: data.description ?? iconTheme.description,
      semver: data.semver ?? iconTheme.semver,
      fileIcons: data.fileIcons ?? iconTheme.fileIcons,
      folderIcons: data.folderIcons ?? iconTheme.folderIcons,
      definition: data.definition ?? iconTheme.definition,
      fallback: data.fallback ?? iconTheme.fallback,
      sourceListingId: data.sourceListingId ?? iconTheme.sourceListingId,
    });
    const saved = await this.repository.saveIconTheme(iconTheme);
    if (data.apply) await this.applyIconThemeUseCase.execute(saved.id);
    this.logger.info(`updateIconThemeUseCase completed id=${saved.id}`);
    return saved;
  }
}
