import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { type ToolGroupWithTools, ToolRepository } from '../repositories/tool.repository';

@Injectable()
export class QueryToolGroupsUseCase {
  constructor(
    private readonly toolsRepository: ToolRepository,
    @InjectPinoLogger(QueryToolGroupsUseCase.name)
    private readonly logger: PinoLogger,
  ) {}

  async execute(): Promise<ToolGroupWithTools[]> {
    this.logger.info('Querying all tool groups');
    return this.toolsRepository.findAllGroups();
  }
}
