import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { DeepPartial } from 'typeorm';
import { ToolEntity } from '../entities/tool.entity';
import { ToolRepository } from '../repositories/tool.repository';

@Injectable()
export class CreateToolUseCase {
  constructor(
    private readonly toolsRepository: ToolRepository,
    @InjectPinoLogger(CreateToolUseCase.name)
    private readonly logger: PinoLogger,
  ) {}

  async execute(data: DeepPartial<ToolEntity>): Promise<ToolEntity> {
    this.logger.info('Creating tool');
    const tool = await this.toolsRepository.createTool(data);
    this.logger.info(`Tool created: ${tool.id}`);
    return tool;
  }
}
