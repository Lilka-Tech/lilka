import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { McpEntity } from '../entities/mcp.entity';
import { McpRepository } from '../repositories/mcp.repository';

@Injectable()
export class QueryMcpByIdUseCase {
  constructor(
    private readonly mcpRepository: McpRepository,
    private readonly logger: PinoLogger,
  ) {}

  async execute(id: string): Promise<McpEntity | null> {
    this.logger.info(`Fetching MCP ${id}`);
    return this.mcpRepository.findById(id);
  }
}
