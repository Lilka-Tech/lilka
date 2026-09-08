import { Injectable, Optional } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { UUID } from '@/server/shared/types/uuid';
import { McpConnectionContract } from '../contracts/mcp-connection.contract';
import { McpEntity } from '../entities/mcp.entity';
import { McpRepository } from '../repositories/mcp.repository';
import { McpToolRepository } from '../repositories/mcp-tool.repository';
import { McpLifecycleCoordinator } from '../services/mcp-lifecycle-coordinator.service';

@Injectable()
export class DisconnectMcpUseCase {
  constructor(
    @InjectPinoLogger(DisconnectMcpUseCase.name)
    private readonly logger: PinoLogger,
    private readonly mcpRepository: McpRepository,
    private readonly mcpToolRepository: McpToolRepository,
    private readonly mcpConnection: McpConnectionContract,
    @Optional() private readonly lifecycle: McpLifecycleCoordinator = new McpLifecycleCoordinator(),
  ) {}

  async execute(id: UUID): Promise<McpEntity> {
    return this.lifecycle.run(id, async () => {
      this.logger.info(`Disconnecting MCP with id ${id}`);

      await this.mcpRepository.findById(id);
      await this.mcpToolRepository.deleteByMcpId(id);
      this.lifecycle.invalidateConnection(id);
      await this.mcpConnection.disconnect(id);

      const mcp = await this.mcpRepository.findById(id);

      this.logger.info(`MCP with id ${id} disconnected`);

      return mcp;
    });
  }
}
