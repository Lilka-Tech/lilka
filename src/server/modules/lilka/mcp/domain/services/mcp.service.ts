import { Injectable, type OnModuleInit } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { InjectRepository } from '@nestjs/typeorm';
import { DeleteResult, Repository } from 'typeorm';
import { McpEntity } from '../entities/mcp.entity';
import { McpRegistry } from './mcp.registry';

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

@Injectable()
export class McpService implements OnModuleInit {
  constructor(
    @InjectRepository(McpEntity)
    private readonly repository: Repository<McpEntity>,
    private readonly mcpRegistry: McpRegistry,
    private readonly eventEmitter: EventEmitter2,
  ) {}

  async onModuleInit() {
    const mcps = await this.queryMcps();
    for (const mcp of mcps) {
      await this.mcpRegistry.connectMcp(mcp);
    }
  }

  async createMcp(data: McpCreateData): Promise<McpEntity> {
    const mcp = this.repository.create(data);
    const saved = await this.repository.save(mcp);
    await this.mcpRegistry.connectMcp(saved);
    this.eventEmitter.emit('mcp.created', saved);
    return saved;
  }

  async updateMcp(data: McpUpdateData): Promise<McpEntity | null> {
    const { id, ...payload } = data;
    await this.repository.update(id, payload);
    const updated = await this.queryMcpById(id);
    if (updated) {
      this.mcpRegistry.disconnectMcp(updated.id);
      await this.mcpRegistry.connectMcp(updated);
      this.eventEmitter.emit('mcp.updated', updated);
    }
    return updated;
  }

  async deleteMcp(id: string): Promise<DeleteResult> {
    this.mcpRegistry.disconnectMcp(id);
    const result = await this.repository.delete(id);
    this.eventEmitter.emit('mcp.deleted', id);
    return result;
  }

  async queryMcps(): Promise<McpEntity[]> {
    return this.repository.find({ order: { createdAt: 'DESC' } });
  }

  async queryMcpById(id: string): Promise<McpEntity | null> {
    return this.repository.findOne({ where: { id } });
  }
}
