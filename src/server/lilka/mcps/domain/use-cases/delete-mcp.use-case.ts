import { McpLifecycleCoordinator } from '../services/mcp-lifecycle-coordinator.service';
import { BadRequestException, Injectable, Optional } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { UUID } from '@/server/shared/types/uuid';
import { McpConnectionContract } from '../contracts/mcp-connection.contract';
import { McpEntity } from '../entities/mcp.entity';
import { McpRepository } from '../repositories/mcp.repository';

@Injectable()
export class DeleteMcpUseCase {
  constructor(
    @InjectPinoLogger(DeleteMcpUseCase.name)
    private readonly logger: PinoLogger,
    private readonly mcpRepository: McpRepository,
    private readonly mcpConnection: McpConnectionContract,
    @Optional() private readonly lifecycle: McpLifecycleCoordinator = new McpLifecycleCoordinator(),
  ) {}

  async execute(id: UUID): Promise<McpEntity> {
    return this.lifecycle.run(id, async () => {
      this.logger.info(`Deleting MCP with id ${id}`);

      const current = await this.mcpRepository.findById(id);
      if (current.originCapabilityId) throw new BadRequestException('Plugin-projected MCPs are read-only; remove the source plugin instead');

      const deleted = await this.mcpRepository.delete(id);
      this.lifecycle.invalidateConnection(id);
      await this.mcpConnection.disconnect(id);

      this.logger.info(`MCP with id ${id} deleted`);

      return deleted;
    });
  }
}
