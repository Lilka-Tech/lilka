import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { EventPublisherContract } from '../contracts/event-publisher.contract';
import { McpEntity } from '../entities/mcp.entity';
import { McpRepository } from '../repositories/mcp.repository';
import { McpRegistry } from '../services/mcp.registry';
import type { McpConnectResult, McpUpdateData } from '../types/mcp.types';
import { QueryMcpByIdUseCase } from './query-mcp-by-id.use-case';
import { TryConnectMcpUseCase } from './try-connect-mcp.use-case';

@Injectable()
export class UpdateMcpUseCase {
  constructor(
    private readonly mcpRepository: McpRepository,
    private readonly mcpRegistry: McpRegistry,
    private readonly queryMcpByIdUseCase: QueryMcpByIdUseCase,
    private readonly tryConnectMcpUseCase: TryConnectMcpUseCase,
    private readonly eventPublisher: EventPublisherContract,
    private readonly logger: PinoLogger,
  ) {}

  async execute(data: McpUpdateData): Promise<{ mcp: McpEntity | null; connect: McpConnectResult }> {
    const { id, ...payload } = data;
    this.logger.info(`Updating MCP ${id}`);
    await this.mcpRepository.update(id, payload);
    const updated = await this.queryMcpByIdUseCase.execute(id);
    if (!updated) {
      return { mcp: null, connect: { success: false, error: 'MCP not found after update' } };
    }
    this.mcpRegistry.disconnectMcp(updated.id);
    const connect = await this.tryConnectMcpUseCase.execute(updated);
    this.eventPublisher.publish('mcp.updated', updated);
    this.logger.info(`Completed updating MCP ${id}`);
    return { mcp: updated, connect };
  }
}
