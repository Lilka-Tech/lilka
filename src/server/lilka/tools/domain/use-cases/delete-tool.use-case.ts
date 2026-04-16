import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { ToolRepository } from '../repositories/tool.repository';

@Injectable()
export class DeleteToolUseCase {
  constructor(
    private readonly toolsRepository: ToolRepository,
    private readonly logger: PinoLogger,
  ) {}

  async execute(id: string): Promise<void> {
    this.logger.info(`Deleting tool: ${id}`);
    await this.toolsRepository.deleteTool(id);
    this.logger.info(`Tool ${id} deleted`);
  }
}
