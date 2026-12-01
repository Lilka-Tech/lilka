import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { AppearanceIconEntity } from '../entities/appearance-icon.entity';
import { AppearanceIconRepository } from '../repositories/appearance-icon.repository';

@Injectable()
export class QueryActiveAppearanceIconUseCase {
  constructor(
    private readonly iconRepository: AppearanceIconRepository,
    @InjectPinoLogger(QueryActiveAppearanceIconUseCase.name)
    private readonly logger: PinoLogger,
  ) {}

  async execute(): Promise<AppearanceIconEntity> {
    this.logger.info('Querying active appearance icon');

    const icon = await this.iconRepository.findActiveAppearanceIcon();

    this.logger.info(`Active appearance icon queried id ${icon.id}`);

    return icon;
  }
}
