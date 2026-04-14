import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { ToolsRepository } from '../repositories/tools.repository';

@Injectable()
export class DeleteToolUseCase {
  constructor(
    private readonly toolsRepository: ToolsRepository,
    private readonly logger: PinoLogger,
  ) {}

  async execute(id: string): Promise<void> {
    this.logger.info(`Deleting tool: ${id}`);
    await this.toolsRepository.deleteTool(id);
    this.logger.info(`Tool ${id} deleted`);
  }
}
