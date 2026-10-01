import { BadRequestException, Injectable, Optional } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { DeepPartial } from 'typeorm';
import { assertUniqueResourceName } from '@/server/lilka/shared/domain/resource-name-uniqueness';
import type { UUID } from '@/server/shared/types/uuid';
import { McpConnectionContract } from '../contracts/mcp-connection.contract';
import { McpActionSurfaceExpansionListSchema } from '../schemas/mcp-action-surface-expansion.schema';
import { McpEntity } from '../entities/mcp.entity';
import { McpRepository } from '../repositories/mcp.repository';
import { McpLifecycleCoordinator } from '../services/mcp-lifecycle-coordinator.service';
import { McpSecurityPolicyService } from '../services/mcp-security-policy.service';

@Injectable()
export class UpdateMcpUseCase {
  constructor(
    @InjectPinoLogger(UpdateMcpUseCase.name)
    private readonly logger: PinoLogger,
    private readonly mcpRepository: McpRepository,
    private readonly mcpConnection: McpConnectionContract,
    private readonly securityPolicy: McpSecurityPolicyService,
    @Optional() private readonly lifecycle: McpLifecycleCoordinator = new McpLifecycleCoordinator(),
  ) {}

  async execute(id: UUID, initialData: DeepPartial<McpEntity>): Promise<McpEntity> {
    let data: DeepPartial<McpEntity> = initialData;

    return this.lifecycle.run(id, async () => {
      this.logger.info(`Updating MCP with id ${id}`);

      const current = await this.mcpRepository.findById(id);
      if (current.originCapabilityId) throw new BadRequestException('Plugin-projected MCPs are read-only; update the source plugin instead');
      if (data.actionSurfaceExpansion !== undefined) {
        data = {
          ...data,
          actionSurfaceExpansion:
            data.actionSurfaceExpansion === null ? null : McpActionSurfaceExpansionListSchema.parse(data.actionSurfaceExpansion),
        };
      }
      if (data.name !== undefined) {
        const name = data.name.trim();
        const existing = (await this.mcpRepository.findAll()).filter((mcp) => (mcp.originProjectId ?? null) === (current.originProjectId ?? null));
        assertUniqueResourceName('MCP', name, existing, id);
        data = { ...data, name };
      }
      const sanitizedConfig = (await this.securityPolicy.validateConfigWithResolvedHost({ ...current, ...data })) as DeepPartial<McpEntity>;

      const updated = await this.mcpRepository.update(id, {
        ...data,
        tools: [],
        transport: sanitizedConfig.transport,
        command: sanitizedConfig.command,
        args: sanitizedConfig.args,
        url: sanitizedConfig.url,
        envData: sanitizedConfig.envData,
      });

      this.lifecycle.invalidateConnection(id);
      await this.mcpConnection.disconnect(id);

      this.logger.info(`MCP with id ${id} updated`);

      return updated;
    });
  }
}
