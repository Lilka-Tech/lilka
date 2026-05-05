import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';

import { McpRepository } from '../repositories/mcp.repository';
import { McpRegistry } from '../services/mcp.registry';

@Injectable()
export class DeleteMcpUseCase {
  constructor(
    private readonly mcpRepository: McpRepository,
    private readonly mcpRegistry: McpRegistry,

    private readonly logger: PinoLogger,
  ) {}

  async execute(id: string): Promise<void> {
    this.logger.info(`Deleting MCP ${id}`);
    this.mcpRegistry.disconnectMcp(id);
    await this.mcpRepository.delete(id);

    this.logger.info(`Completed deleting MCP ${id}`);
  }
}
