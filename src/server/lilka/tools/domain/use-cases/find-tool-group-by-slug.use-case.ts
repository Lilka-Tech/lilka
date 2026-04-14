import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { ToolGroupEntity } from '../entities/tool-group.entity';
import { ToolsRepository } from '../repositories/tools.repository';

@Injectable()
export class FindToolGroupBySlugUseCase {
  constructor(
    private readonly toolsRepository: ToolsRepository,
    private readonly logger: PinoLogger,
  ) {}

  async execute(slug: string): Promise<ToolGroupEntity | null> {
    this.logger.info(`Finding tool group by slug: ${slug}`);
    return this.toolsRepository.findGroupBySlug(slug);
  }
}
