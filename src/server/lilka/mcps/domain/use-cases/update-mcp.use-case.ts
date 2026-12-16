import { BadRequestException, Injectable, Optional } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { DeepPartial } from 'typeorm';
import { assertUniqueResourceName } from '@/server/shared/domain/resource-name-uniqueness';
import type { UUID } from '@/server/shared/types/uuid';
import { McpConnectionContract } from '../contracts/mcp-connection.contract';
import { McpEntity } from '../entities/mcp.entity';
import { McpRepository } from '../repositories/mcp.repository';
import { McpLifecycleCoordinator } from '../services/mcp-lifecycle-coordinator.service';
import { McpSecurityPolicyService } from '../services/mcp-security-policy.service';

const CONNECTION_FIELDS: ReadonlyArray<keyof McpEntity> = ['name', 'transport', 'command', 'args', 'url', 'envData'];

function hasConnectionFieldChanges(data: DeepPartial<McpEntity>): boolean {
  return CONNECTION_FIELDS.some((key) => data[key] !== undefined);
}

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

      // Updating only the declarative System 1 exploration profile preserves live tools & connection.
      if (!hasConnectionFieldChanges(data) && data.explorationProfile !== undefined) {
        const updated = await this.mcpRepository.update(id, {
          explorationProfile: data.explorationProfile,
        });
        this.logger.info(`MCP exploration profile updated for ${id}`);
        return updated;
      }

      if (current.originCapabilityId) throw new BadRequestException('Plugin-projected MCPs are read-only; update the source plugin instead');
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
