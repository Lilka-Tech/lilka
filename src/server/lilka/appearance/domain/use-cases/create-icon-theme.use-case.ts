import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import type { AppearanceIconThemeInput } from '../dtos/appearance.dto';
import type { AppearanceIconThemeEntity } from '../entities/appearance-icon-theme.entity';
import { AppearanceRepository } from '../repositories/appearance.repository';
import { AppearanceIconThemeSafetyService } from '../services/appearance-icon-theme-safety.service';
import { ApplyIconThemeUseCase } from './apply-icon-theme.use-case';

@Injectable()
export class CreateIconThemeUseCase {
  constructor(
    private readonly repository: AppearanceRepository,
    private readonly iconThemeSafety: AppearanceIconThemeSafetyService,
    private readonly applyIconThemeUseCase: ApplyIconThemeUseCase,
    private readonly logger: PinoLogger,
  ) {}

  async execute(data: AppearanceIconThemeInput & { sourceListingId?: string | null; apply?: boolean }): Promise<AppearanceIconThemeEntity> {
    this.logger.info(`createIconThemeUseCase input=${data.name}`);
    this.iconThemeSafety.assertSafeInlineIconThemeDefinition(data.definition);
    const iconTheme = await this.repository.saveIconTheme(
      this.repository.createIconTheme({
        name: data.name,
        description: data.description,
        semver: data.semver,
        fileIcons: data.fileIcons,
        folderIcons: data.folderIcons,
        definition: data.definition ?? null,
        fallback: data.fallback,
        sourceListingId: data.sourceListingId ?? null,
      }),
    );
    if (data.apply) await this.applyIconThemeUseCase.execute(iconTheme.id);
    this.logger.info(`createIconThemeUseCase completed id=${iconTheme.id}`);
    return iconTheme;
  }
}
