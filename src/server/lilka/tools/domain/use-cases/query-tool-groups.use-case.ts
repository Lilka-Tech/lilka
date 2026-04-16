import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { ToolGroupEntity } from '../entities/tool-group.entity';
import { ToolRepository } from '../repositories/tool.repository';

@Injectable()
export class QueryToolGroupsUseCase {
  constructor(
    private readonly toolsRepository: ToolRepository,
    private readonly logger: PinoLogger,
  ) {}

  async execute(): Promise<ToolGroupEntity[]> {
    this.logger.info('Querying all tool groups');
    return this.toolsRepository.findAllGroups();
  }
}
