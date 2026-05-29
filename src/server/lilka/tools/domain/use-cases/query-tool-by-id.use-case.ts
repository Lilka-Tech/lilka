import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { ToolEntity } from '../entities/tool.entity';
import { ToolRepository } from '../repositories/tool.repository';

@Injectable()
export class QueryToolByIdUseCase {
  constructor(
    private readonly toolsRepository: ToolRepository,
    @InjectPinoLogger(QueryToolByIdUseCase.name)
    private readonly logger: PinoLogger,
  ) {}

  async execute(id: string): Promise<ToolEntity | null> {
    this.logger.info(`Querying tool by id: ${id}`);
    return this.toolsRepository.findById(id);
  }
}
