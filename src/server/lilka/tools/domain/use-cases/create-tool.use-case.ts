import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { DeepPartial } from 'typeorm';
import { ToolEntity } from '../entities/tool.entity';
import { ToolsRepository } from '../repositories/tools.repository';

@Injectable()
export class CreateToolUseCase {
  constructor(
    private readonly toolsRepository: ToolsRepository,
    private readonly logger: PinoLogger,
  ) {}

  async execute(data: DeepPartial<ToolEntity>): Promise<ToolEntity> {
    this.logger.info('Creating tool');
    const tool = await this.toolsRepository.createTool(data);
    this.logger.info(`Tool created: ${tool.id}`);
    return tool;
  }
}
