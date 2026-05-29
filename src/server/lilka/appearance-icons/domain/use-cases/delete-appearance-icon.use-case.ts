import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { UUID } from '@/server/shared/types/uuid';
import { AppearanceIconEntity } from '../entities/appearance-icon.entity';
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

  async execute(id: UUID): Promise<void> {
    this.logger.info(`Deleting appearance icon ${id}`);

    const icon = await this.iconRepository.findAppearanceIconById(id);

    this.ensureIconCanBeDeleted(icon.name);

    await this.iconRepository.deleteAppearanceIcon(id);

    await this.activateDefaultIfNeeded(icon.isActive);

    this.logger.info(`Appearance icon ${id} deleted successfully`);
  }

  private ensureIconCanBeDeleted(name: string): void {
    if (name === AppearanceIconEntity.DEFAULT_NAME) throw new BadRequestException('Default appearance icon cannot be deleted');
  }

  private async activateDefaultIfNeeded(deletedIconWasActive: boolean): Promise<void> {
    if (!deletedIconWasActive) return;

    const defaultIcon = await this.iconRepository.findAppearanceIconByName(AppearanceIconEntity.DEFAULT_NAME);

    if (!defaultIcon) return;

    await this.activateAppearanceIconUseCase.execute(defaultIcon.id);

    this.logger.info(`Default appearance icon activated`);
  }
}
