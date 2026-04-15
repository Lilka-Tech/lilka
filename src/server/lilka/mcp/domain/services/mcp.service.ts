import { Injectable } from '@nestjs/common';
import { EventPublisherContract } from '../contracts/event-publisher.contract';
import { McpEntity } from '../entities/mcp.entity';
import { McpRepository } from '../repositories/mcp.repository';
import { McpRegistry } from './mcp.registry';
import { PinoLogger } from 'nestjs-pino';

export interface McpCreateData {
  name: string;
  transport: 'sse' | 'stdio';
  command?: string;
  args?: string[];
  url?: string;
  envData?: Record<string, string>;
}

export interface McpUpdateData extends Partial<McpCreateData> {
  id: string;
}

export interface McpConnectResult {
  success: boolean;
  error?: string;
}

@Injectable()
export class McpService {
  constructor(
    private readonly logger: PinoLogger,
    private readonly mcpRepository: McpRepository,
    private readonly mcpRegistry: McpRegistry,
    private readonly eventPublisher: EventPublisherContract,
  ) {
    this.logger.setContext(McpService.name);}

  /**
   * Warm up all persisted MCP connections. Invoked by
   * `McpLifecycleAdapter` during module init — the domain layer stays
   * framework-agnostic by exposing this as a plain method.
   */
  async warmupConnections(): Promise<void> {
    this.logger.info('Warming up all MCP connections');
    const mcps = await this.queryMcps();
    for (const mcp of mcps) {
      await this.tryConnect(mcp);
    }
  }

  async createMcp(data: McpCreateData): Promise<{ mcp: McpEntity; connect: McpConnectResult }> {
    const mcp = this.mcpRepository.createDraft(data);
    const saved = await this.mcpRepository.save(mcp);
    const connect = await this.tryConnect(saved);
    this.eventPublisher.publish('mcp.created', saved);
    return { mcp: saved, connect };
  }

  async updateMcp(
    data: McpUpdateData,
  ): Promise<{ mcp: McpEntity | null; connect: McpConnectResult }> {
    const { id, ...payload } = data;
    await this.mcpRepository.update(id, payload);
    const updated = await this.queryMcpById(id);
    if (!updated) {
      return { mcp: null, connect: { success: false, error: 'MCP not found after update' } };
    }
    this.mcpRegistry.disconnectMcp(updated.id);
    const connect = await this.tryConnect(updated);
    this.eventPublisher.publish('mcp.updated', updated);
    return { mcp: updated, connect };
  }

  private async tryConnect(mcp: McpEntity): Promise<McpConnectResult> {
    try {
      await this.mcpRegistry.connectMcp(mcp);
      return { success: true };
    } catch (err) {
      const error = err instanceof Error ? err.message : String(err);
      this.logger.error(`MCP connect failed for ${mcp.name}: ${error}`);
      return { success: false, error };
    }
  }

  async deleteMcp(id: string): Promise<void> {
    this.mcpRegistry.disconnectMcp(id);
    await this.mcpRepository.delete(id);
    this.eventPublisher.publish('mcp.deleted', id);
  }

  async queryMcps(): Promise<McpEntity[]> {
    return this.mcpRepository.findAll();
  }

  async queryMcpById(id: string): Promise<McpEntity | null> {
    return this.mcpRepository.findById(id);
  }
}
