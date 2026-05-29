import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { UUID } from '@/server/shared/types/uuid';
import { McpConnectionContract } from '../contracts/mcp-connection.contract';
import { McpEntity } from '../entities/mcp.entity';
import { McpRepository } from '../repositories/mcp.repository';
import { McpToolRepository } from '../repositories/mcp-tool.repository';

@Injectable()
export class DeleteMcpUseCase {
  constructor(
    @InjectPinoLogger(DeleteMcpUseCase.name)
    private readonly logger: PinoLogger,
    private readonly mcpRepository: McpRepository,
    private readonly mcpToolRepository: McpToolRepository,
    private readonly mcpConnection: McpConnectionContract,
  ) {}

  async execute(id: UUID): Promise<McpEntity> {
    this.logger.info(`Deleting MCP with id ${id}`);

    if (this.mcpConnection.isConnected(id)) {
      await this.mcpConnection.disconnect(id);
    }

    await this.mcpToolRepository.deleteByMcpId(id);
    const deleted = await this.mcpRepository.delete(id);

    this.logger.info(`MCP with id ${id} deleted`);

    return deleted;
  }
}
