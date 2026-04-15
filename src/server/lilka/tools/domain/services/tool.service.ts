import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { DeepPartial } from 'typeorm';
import { ToolEntity } from '../entities/tool.entity';
import { ToolsRepository } from '../repositories/tools.repository';
import type { ToolQueryFilter } from '../types/tool-query-filter.type';

@Injectable()
export class ToolService {
  constructor(
    private readonly logger: PinoLogger,
    private readonly toolsRepository: ToolsRepository,
  ) {
    this.logger.setContext(ToolService.name);
  }

  async queryTools(filter?: ToolQueryFilter): Promise<ToolEntity[]> {
    this.logger.info(`Querying tools with filter: ${JSON.stringify(filter)}`);
    if (filter?.name !== undefined) {
      return this.toolsRepository.findByName(filter.name);
    }
    if (filter?.groupId !== undefined) {
      return this.toolsRepository.findByGroupId(filter.groupId);
    }
    return this.toolsRepository.findAll();
  }

  async queryToolById(id: string): Promise<ToolEntity | null> {
    this.logger.info(`Querying tool by id: ${id}`);
    return this.toolsRepository.findById(id);
  }

  async createTool(data: DeepPartial<ToolEntity>): Promise<ToolEntity> {
    this.logger.info('Creating tool');
    const tool = await this.toolsRepository.createTool(data);
    this.logger.info(`Tool created: ${tool.id}`);
    return tool;
  }

  async updateTool(id: string, data: DeepPartial<ToolEntity>): Promise<ToolEntity | null> {
    this.logger.info(`Updating tool: ${id}`);
    await this.toolsRepository.updateTool(id, data);
    this.logger.info(`Tool ${id} updated`);
    return this.toolsRepository.findToolByIdBare(id);
  }

  async deleteTool(id: string): Promise<void> {
    this.logger.info(`Deleting tool: ${id}`);
    await this.toolsRepository.deleteTool(id);
    this.logger.info(`Tool ${id} deleted`);
  }
}
