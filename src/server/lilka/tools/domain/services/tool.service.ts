import { Injectable, Logger } from '@nestjs/common';
import { DeepPartial } from 'typeorm';
import { ToolEntity } from '../entities/tool.entity';
import { ToolsRepository } from '../repositories/tools.repository';

export interface ToolQueryFilter {
  name?: string;
  groupId?: string;
}

@Injectable()
export class ToolService {
  private readonly logger = new Logger(ToolService.name);

  constructor(private readonly toolsRepository: ToolsRepository) {}

  async queryTools(filter?: ToolQueryFilter): Promise<ToolEntity[]> {
    this.logger.log(`Querying tools with filter: ${JSON.stringify(filter)}`);
    if (filter?.name !== undefined) {
      return this.toolsRepository.findByName(filter.name);
    }
    if (filter?.groupId !== undefined) {
      return this.toolsRepository.findByGroupId(filter.groupId);
    }
    return this.toolsRepository.findAll();
  }

  async queryToolById(id: string): Promise<ToolEntity | null> {
    this.logger.log(`Querying tool by id: ${id}`);
    return this.toolsRepository.findById(id);
  }

  async createTool(data: DeepPartial<ToolEntity>): Promise<ToolEntity> {
    this.logger.log('Creating tool');
    const tool = await this.toolsRepository.createTool(data);
    this.logger.log(`Tool created: ${tool.id}`);
    return tool;
  }

  async updateTool(id: string, data: DeepPartial<ToolEntity>): Promise<ToolEntity | null> {
    this.logger.log(`Updating tool: ${id}`);
    await this.toolsRepository.updateTool(id, data);
    this.logger.log(`Tool ${id} updated`);
    return this.toolsRepository.findToolByIdBare(id);
  }

  async deleteTool(id: string): Promise<void> {
    this.logger.log(`Deleting tool: ${id}`);
    await this.toolsRepository.deleteTool(id);
    this.logger.log(`Tool ${id} deleted`);
  }
}
