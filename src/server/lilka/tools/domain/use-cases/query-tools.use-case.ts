import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import type { ToolQueryFilter } from '../dtos/tool.dto';
import { ToolEntity } from '../entities/tool.entity';
import { ToolRepository } from '../repositories/tool.repository';

@Injectable()
export class QueryToolsUseCase {
  constructor(
    private readonly toolsRepository: ToolRepository,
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
