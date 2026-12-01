import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { AppearanceIconEntity } from '../entities/appearance-icon.entity';
import { AppearanceIconRepository } from '../repositories/appearance-icon.repository';

@Injectable()
export class QueryAppearanceIconsUseCase {
  constructor(
    private readonly iconRepository: AppearanceIconRepository,
    @InjectPinoLogger(QueryAppearanceIconsUseCase.name)
    private readonly logger: PinoLogger,
  ) {}

  async execute(): Promise<AppearanceIconEntity[]> {
    this.logger.info('Querying appearance icons');

    const icons = await this.iconRepository.listAppearanceIcons();

    this.logger.info(`Appearance icons queried count ${icons.length}`);

    return icons;
  }
}
