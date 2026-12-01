import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { UUID } from '@/server/shared/types/uuid';
import { AppearanceIconRepository } from '../repositories/appearance-icon.repository';
import { ActivateAppearanceIconUseCase } from './activate-appearance-icon.use-case';

@Injectable()
export class DeleteAppearanceIconUseCase {
  constructor(
    private readonly activateAppearanceIconUseCase: ActivateAppearanceIconUseCase,
    private readonly iconRepository: AppearanceIconRepository,
    @InjectPinoLogger(DeleteAppearanceIconUseCase.name)
    private readonly logger: PinoLogger,
  ) {}

  async execute(id: UUID, expectedMarketplaceId?: string): Promise<void> {
    this.logger.info(`Deleting appearance icon ${id}`);

    await this.iconRepository.deleteManagedAppearanceIcon(id, expectedMarketplaceId);
  }
}
