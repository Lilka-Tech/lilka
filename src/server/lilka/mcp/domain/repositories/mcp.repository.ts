import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { McpEntity } from '../entities/mcp.entity';
import type { McpCreateData, McpUpdatePayload } from '../types/mcp.types';

export type { McpCreateData, McpUpdatePayload };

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
    return this.repo.findOne({ where: { id: id as string } });
  }

  createDraft(data: McpCreateData): McpEntity {
    return this.repo.create(data);
  }

  async save(entity: McpEntity): Promise<McpEntity> {
    return this.repo.save(entity);
  }

  async update(id: string, payload: McpUpdatePayload): Promise<void> {
    await this.repo.update(id as string, payload);
  }

  async delete(id: string): Promise<void> {
    await this.repo.delete(id as string);
  }
}
