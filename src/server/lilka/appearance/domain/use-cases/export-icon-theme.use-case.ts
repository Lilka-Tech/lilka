import { Injectable, NotFoundException } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import type { AppearanceIconThemeInput } from '../dtos/appearance.dto';
import { AppearanceRepository } from '../repositories/appearance.repository';

@Injectable()
export class ExportIconThemeUseCase {
  constructor(
    private readonly repository: AppearanceRepository,
    private readonly logger: PinoLogger,
  ) {}

  async execute(id: string): Promise<AppearanceIconThemeInput> {
    this.logger.info(`exportIconThemeUseCase input=${id}`);
    const iconTheme = await this.repository.findIconThemeById(id);
    if (!iconTheme) throw new NotFoundException('Icon theme not found');
    const result = {
      manifestVersion: '1.0' as const,
      type: 'iconTheme' as const,
      name: iconTheme.name,
      description: iconTheme.description,
      semver: iconTheme.semver,
      fileIcons: iconTheme.fileIcons,
      folderIcons: iconTheme.folderIcons,
      definition: iconTheme.definition ?? undefined,
      fallback: iconTheme.fallback,
    };
    this.logger.info(`exportIconThemeUseCase completed id=${id}`);
    return result;
  }
}
