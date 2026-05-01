import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import type { AppearanceThemeInput } from '../dtos/appearance.dto';
import type { AppearanceThemeEntity } from '../entities/appearance-theme.entity';
import { AppearanceRepository } from '../repositories/appearance.repository';
import { ApplyThemeUseCase } from './apply-theme.use-case';

@Injectable()
export class CreateThemeUseCase {
  constructor(
    private readonly repository: AppearanceRepository,
    private readonly applyThemeUseCase: ApplyThemeUseCase,
    private readonly logger: PinoLogger,
  ) {}

  async execute(data: AppearanceThemeInput & { sourceListingId?: string | null; apply?: boolean }): Promise<AppearanceThemeEntity> {
    this.logger.info(`createThemeUseCase input=${data.name}`);
    const theme = await this.repository.saveTheme(
      this.repository.createTheme({
        name: data.name,
        description: data.description,
        semver: data.semver,
        modeHint: data.modeHint,
        tokens: data.tokens,
        preview: data.preview ?? null,
        sourceListingId: data.sourceListingId ?? null,
      }),
    );
    if (data.apply) await this.applyThemeUseCase.execute(theme.id);
    this.logger.info(`createThemeUseCase completed id=${theme.id}`);
    return theme;
  }
}
