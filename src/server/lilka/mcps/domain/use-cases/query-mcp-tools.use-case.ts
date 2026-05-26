import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import type { McpTool } from '../entities/mcp.entity';
import { McpToolRepository } from '../repositories/mcp-tool.repository';

@Injectable()
export class QueryMcpToolsUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly mcpToolRepository: McpToolRepository,
  ) {}

  async execute(mcpNames: string[]): Promise<McpTool[]> {
    this.logger.info({ count: mcpNames.length }, 'Querying MCP tools');

    const tools = await this.mcpToolRepository.findByMcpNames(mcpNames);

    this.logger.info({ count: tools.length }, 'MCP tools queried');

    return tools;
  }
}
