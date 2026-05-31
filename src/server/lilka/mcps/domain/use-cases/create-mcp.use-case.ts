import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { DeepPartial } from 'typeorm';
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

  async execute(data: DeepPartial<McpEntity>): Promise<McpEntity> {
    this.logger.info(`Creating MCP with name ${data.name}`);

    const saved = await this.mcpRepository.create((await this.securityPolicy.validateConfigWithResolvedHost(data)) as DeepPartial<McpEntity>);

    this.logger.info(`MCP with id ${saved.id} created`);

    return saved;
  }
}
