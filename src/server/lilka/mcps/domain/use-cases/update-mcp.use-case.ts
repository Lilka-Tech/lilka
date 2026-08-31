import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { DeepPartial } from 'typeorm';
import type { UUID } from '@/server/shared/types/uuid';
import { McpConnectionContract } from '../contracts/mcp-connection.contract';
import { McpEntity } from '../entities/mcp.entity';
import { McpRepository } from '../repositories/mcp.repository';
import { McpToolRepository } from '../repositories/mcp-tool.repository';
import { McpSecurityPolicyService } from '../services/mcp-security-policy.service';

@Injectable()
export class UpdateMcpUseCase {
  constructor(
    @InjectPinoLogger(UpdateMcpUseCase.name)
    private readonly logger: PinoLogger,
    private readonly mcpRepository: McpRepository,
    private readonly mcpToolRepository: McpToolRepository,
    private readonly mcpConnection: McpConnectionContract,
    private readonly securityPolicy: McpSecurityPolicyService,
  ) {}

  async execute(id: UUID, data: DeepPartial<McpEntity>): Promise<McpEntity> {
    this.logger.info(`Updating MCP with id ${id}`);

    const current = await this.mcpRepository.findById(id);
    if (current.originCapabilityId) throw new BadRequestException('Plugin-projected MCPs are read-only; update the source plugin instead');
    const sanitizedConfig = (await this.securityPolicy.validateConfigWithResolvedHost({ ...current, ...data })) as DeepPartial<McpEntity>;

    if (this.mcpConnection.isConnected(id)) {
      await this.mcpConnection.disconnect(id);
      await this.mcpToolRepository.deleteByMcpId(id);
    }

    const updated = await this.mcpRepository.update(id, {
      ...data,
      transport: sanitizedConfig.transport,
      command: sanitizedConfig.command,
      args: sanitizedConfig.args,
      url: sanitizedConfig.url,
      envData: sanitizedConfig.envData,
    });

    this.logger.info(`MCP with id ${id} updated`);

    return updated;
  }
}
