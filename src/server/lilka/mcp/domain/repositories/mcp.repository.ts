import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { McpEntity } from '../entities/mcp.entity';

export interface McpCreateData {
  name: string;
  transport: 'sse' | 'stdio';
  command?: string;
  args?: string[];
  url?: string;
  envData?: Record<string, string>;
}

export interface McpUpdatePayload {
  name?: string;
  transport?: 'sse' | 'stdio';
  command?: string;
  args?: string[];
  url?: string;
  envData?: Record<string, string>;
}

@Injectable()
export class McpRepository {
  constructor(
    @InjectRepository(McpEntity)
    private readonly repo: Repository<McpEntity>,
  ) {}

  async findAll(): Promise<McpEntity[]> {
    return this.repo.find({ order: { createdAt: 'DESC' } });
  }

  async findById(id: string): Promise<McpEntity | null> {
    return this.repo.findOne({ where: { id } });
  }

  createDraft(data: McpCreateData): McpEntity {
    return this.repo.create(data);
  }

  async save(entity: McpEntity): Promise<McpEntity> {
    return this.repo.save(entity);
  }

  async update(id: string, payload: McpUpdatePayload): Promise<void> {
    await this.repo.update(id, payload);
  }

  async delete(id: string): Promise<void> {
    await this.repo.delete(id);
  }
}
