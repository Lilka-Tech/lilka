import { McpLifecycleCoordinator } from '../services/mcp-lifecycle-coordinator.service';
import { ConflictException, Injectable, Optional } from '@nestjs/common';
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
    @Optional() private readonly lifecycle: McpLifecycleCoordinator = new McpLifecycleCoordinator(),
  ) {}

  async execute(id: UUID): Promise<McpEntity> {
    this.logger.info(`Connecting MCP with id ${id}`);

    const { mcp, attempt } = await this.lifecycle.run(id, async () => {
      const mcp = await this.mcpRepository.findById(id);
      // A failed catalogue write must leave the existing session intact.
      await this.mcpToolRepository.deleteByMcpId(id);
      this.lifecycle.invalidateConnection(id);
      await this.mcpConnection.disconnect(id);
      return { mcp, attempt: this.lifecycle.beginConnection(id) };
    });

    let connected: McpEntity;
    try {
      if (!this.lifecycle.isCurrentConnection(id, attempt)) throw new ConflictException('MCP connection was cancelled by a newer operation.');
      const discoveredTools = await this.mcpConnection.connect(mcp);
      connected = await this.lifecycle.run(id, async () => {
        if (!this.lifecycle.isCurrentConnection(id, attempt)) throw new ConflictException('MCP connection was cancelled by a newer operation.');
        await this.mcpToolRepository.replaceForMcp(mcp, discoveredTools);
        return this.mcpRepository.findById(id);
      });
    } catch (error) {
      await this.lifecycle.run(id, async () => {
        if (this.lifecycle.isCurrentConnection(id, attempt)) await this.mcpConnection.disconnect(id);
      });
      throw error;
    } finally {
      this.lifecycle.finishConnection(id, attempt);
    }

    this.logger.info(`MCP with id ${id} connected`);

    return connected;
  }
}
