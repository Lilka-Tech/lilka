import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { ToolEntity } from '../entities/tool.entity';
import { ToolRepository } from '../repositories/tool.repository';
import type { ToolQueryFilter } from '../types/tool.types';

@Injectable()
export class QueryToolsUseCase {
  constructor(
    private readonly toolsRepository: ToolRepository,
    @InjectPinoLogger(QueryToolsUseCase.name)
    private readonly logger: PinoLogger,
  ) {}

  async execute(filter?: ToolQueryFilter): Promise<ToolEntity[]> {
    this.logger.debug(`Querying tools with filter: ${JSON.stringify(filter)}`);
    if (filter?.name !== undefined) {
      return this.toolsRepository.findByName(filter.name);
    }
    if (filter?.groupId !== undefined) {
      return this.toolsRepository.findByGroupId(filter.groupId);
    }
    return this.toolsRepository.findAll();
  }
}
