import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { DeepPartial } from 'typeorm';
import { ToolEntity } from '../entities/tool.entity';
import { ToolRepository } from '../repositories/tool.repository';

@Injectable()
export class UpdateToolUseCase {
  constructor(
    private readonly toolsRepository: ToolRepository,
    @InjectPinoLogger(UpdateToolUseCase.name)
    private readonly logger: PinoLogger,
  ) {}

  async execute(id: string, data: DeepPartial<ToolEntity>): Promise<ToolEntity | null> {
    this.logger.info(`Updating tool: ${id}`);
    await this.toolsRepository.updateTool(id, data);
    this.logger.info(`Tool ${id} updated`);
    return this.toolsRepository.findToolByIdBare(id);
  }
}
