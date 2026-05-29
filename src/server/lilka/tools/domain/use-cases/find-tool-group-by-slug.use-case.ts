import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { ToolGroupEntity } from '../entities/tool-group.entity';
import { ToolRepository } from '../repositories/tool.repository';

@Injectable()
export class FindToolGroupBySlugUseCase {
  constructor(
    private readonly toolsRepository: ToolRepository,
    @InjectPinoLogger(FindToolGroupBySlugUseCase.name)
    private readonly logger: PinoLogger,
  ) {}

  async execute(slug: string): Promise<ToolGroupEntity | null> {
    this.logger.info(`Finding tool group by slug: ${slug}`);
    return this.toolsRepository.findGroupBySlug(slug);
  }
}
