import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';

import type { McpConnectResult, McpCreateData } from '../dtos/mcp.dto';
import { McpEntity } from '../entities/mcp.entity';
import { McpRepository } from '../repositories/mcp.repository';
import { TryConnectMcpUseCase } from './try-connect-mcp.use-case';

@Injectable()
export class CreateMcpUseCase {
  constructor(
    private readonly mcpRepository: McpRepository,
    private readonly tryConnectMcpUseCase: TryConnectMcpUseCase,

    private readonly logger: PinoLogger,
  ) {}

  async execute(data: McpCreateData): Promise<{ mcp: McpEntity; connect: McpConnectResult }> {
    this.logger.info(`Creating MCP: ${data.name}`);
    const draft = this.mcpRepository.createDraft(data);
    const saved = await this.mcpRepository.save(draft);
    const connect = await this.tryConnectMcpUseCase.execute(saved);

    this.logger.info(`Completed creating MCP: ${data.name}`);
    return { mcp: saved, connect };
  }
}
