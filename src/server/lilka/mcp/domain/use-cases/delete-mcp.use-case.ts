import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { EventPublisherContract } from '../contracts/event-publisher.contract';
import { McpRepository } from '../repositories/mcp.repository';
import { McpRegistry } from '../services/mcp.registry';

@Injectable()
export class DeleteMcpUseCase {
  constructor(
    private readonly mcpRepository: McpRepository,
    private readonly mcpRegistry: McpRegistry,
    private readonly eventPublisher: EventPublisherContract,
    private readonly logger: PinoLogger,
  ) {}

  async execute(id: string): Promise<void> {
    this.logger.info(`Deleting MCP ${id}`);
    this.mcpRegistry.disconnectMcp(id);
    await this.mcpRepository.delete(id);
    this.eventPublisher.publish('mcp.deleted', id);
    this.logger.info(`Completed deleting MCP ${id}`);
  }
}
