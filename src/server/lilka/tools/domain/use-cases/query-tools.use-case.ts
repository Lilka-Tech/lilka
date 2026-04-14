import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { ToolEntity } from '../entities/tool.entity';
import { ToolsRepository } from '../repositories/tools.repository';
import type { ToolQueryFilter } from '../types/tool-query-filter.type';

@Injectable()
export class QueryToolsUseCase {
  constructor(
    private readonly toolsRepository: ToolsRepository,
    private readonly logger: PinoLogger,
  ) {}

  async execute(filter?: ToolQueryFilter): Promise<ToolEntity[]> {
    this.logger.info(`Querying tools with filter: ${JSON.stringify(filter)}`);
    if (filter?.name !== undefined) {
      return this.toolsRepository.findByName(filter.name);
    }
    if (filter?.groupId !== undefined) {
      return this.toolsRepository.findByGroupId(filter.groupId);
    }
    return this.toolsRepository.findAll();
  }
}
