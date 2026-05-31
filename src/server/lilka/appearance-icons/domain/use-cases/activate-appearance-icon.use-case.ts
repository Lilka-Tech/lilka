import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { UUID } from '@/server/shared/types/uuid';
import { AppearanceIconEntity } from '../entities/appearance-icon.entity';
import { AppearanceIconRepository } from '../repositories/appearance-icon.repository';

@Injectable()
export class ActivateAppearanceIconUseCase {
  constructor(
    private readonly iconRepository: AppearanceIconRepository,
    @InjectPinoLogger(ActivateAppearanceIconUseCase.name)
    private readonly logger: PinoLogger,
  ) {}

  async execute(id: UUID): Promise<AppearanceIconEntity> {
    this.logger.info(`Activating appearance icon with id ${id}`);

    const activatedIcon = await this.iconRepository.activateAppearanceIcon(id);

    this.logger.info(`Appearance icon with id ${activatedIcon.id} activated`);

    return activatedIcon;
  }
}
