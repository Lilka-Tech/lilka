import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { ToolRepository } from '../repositories/tool.repository';

@Injectable()
export class DeleteToolUseCase {
  constructor(
    private readonly toolsRepository: ToolRepository,
    @InjectPinoLogger(DeleteToolUseCase.name)
    private readonly logger: PinoLogger,
  ) {}

  async execute(id: string): Promise<void> {
    this.logger.info(`Deleting tool: ${id}`);
    await this.toolsRepository.deleteTool(id);
    this.logger.info(`Tool ${id} deleted`);
  }
}
