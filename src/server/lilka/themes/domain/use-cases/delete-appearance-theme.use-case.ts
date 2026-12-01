import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { UUID } from '@/server/shared/types/uuid';
import { AppearanceThemeRepository } from '../repositories/appearance-theme.repository';

@Injectable()
export class DeleteAppearanceThemeUseCase {
  constructor(
    private readonly themeRepository: AppearanceThemeRepository,
    @InjectPinoLogger(DeleteAppearanceThemeUseCase.name)
    private readonly logger: PinoLogger,
  ) {}

  async execute(id: UUID, expectedMarketplaceId?: string): Promise<void> {
    this.logger.info(`Deleting appearance theme with id ${id}`);

    await this.themeRepository.deleteManagedAppearanceTheme(id, expectedMarketplaceId);
  }
}
