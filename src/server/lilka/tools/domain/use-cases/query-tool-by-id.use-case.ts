import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { ToolEntity } from '../entities/tool.entity';
import { ToolsRepository } from '../repositories/tools.repository';

@Injectable()
export class QueryToolByIdUseCase {
  constructor(
    private readonly toolsRepository: ToolsRepository,
    private readonly logger: PinoLogger,
  ) {}

  async execute(id: string): Promise<ToolEntity | null> {
    this.logger.info(`Querying tool by id: ${id}`);
    return this.toolsRepository.findById(id);
  }
}
