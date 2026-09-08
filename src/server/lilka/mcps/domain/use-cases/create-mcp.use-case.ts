import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { DeepPartial } from 'typeorm';
import { assertUniqueResourceName } from '@/server/lilka/shared/domain/resource-name-uniqueness';
import { McpEntity } from '../entities/mcp.entity';
import { McpRepository } from '../repositories/mcp.repository';
import { McpSecurityPolicyService } from '../services/mcp-security-policy.service';

@Injectable()
export class CreateMcpUseCase {
  constructor(
    @InjectPinoLogger(CreateMcpUseCase.name)
    private readonly logger: PinoLogger,
    private readonly mcpRepository: McpRepository,
    private readonly securityPolicy: McpSecurityPolicyService,
  ) {}

  async validateConfig(data: DeepPartial<McpEntity>): Promise<DeepPartial<McpEntity>> {
    return (await this.securityPolicy.validateConfigWithResolvedHost(data)) as DeepPartial<McpEntity>;
  }

  async execute(data: DeepPartial<McpEntity>): Promise<McpEntity> {
    this.logger.info(`Creating MCP with name ${data.name}`);

    const name = data.name?.trim() ?? '';
    const existing = (await this.mcpRepository.findAll()).filter((mcp) => (mcp.originProjectId ?? null) === (data.originProjectId ?? null));
    assertUniqueResourceName('MCP', name, existing);
    const saved = await this.mcpRepository.create(await this.validateConfig({ ...data, name }));

    this.logger.info(`MCP with id ${saved.id} created`);

    return saved;
  }
}
