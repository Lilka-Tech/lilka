import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { UUID } from '@/server/shared/types/uuid';
import { McpConnectionContract } from '../contracts/mcp-connection.contract';
import { McpEntity } from '../entities/mcp.entity';
import { McpRepository } from '../repositories/mcp.repository';
import { McpToolRepository } from '../repositories/mcp-tool.repository';

@Injectable()
export class ConnectMcpUseCase {
  constructor(
    @InjectPinoLogger(ConnectMcpUseCase.name)
    private readonly logger: PinoLogger,
    private readonly mcpRepository: McpRepository,
    private readonly mcpToolRepository: McpToolRepository,
    private readonly mcpConnection: McpConnectionContract,
  ) {}

  async execute(id: UUID): Promise<McpEntity> {
    this.logger.info(`Connecting MCP with id ${id}`);

    const mcp = await this.mcpRepository.findById(id);

    if (this.mcpConnection.isConnected(id)) {
      await Promise.all([this.mcpConnection.disconnect(id), this.mcpToolRepository.deleteByMcpId(id)]);
    }

    const discoveredTools = await this.mcpConnection.connect(mcp);
    await this.mcpToolRepository.replaceForMcp(mcp, discoveredTools);

    const connected = await this.mcpRepository.findById(id);

    this.logger.info(`MCP with id ${id} connected`);

    return connected;
  }
}
