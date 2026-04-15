import { Injectable } from '@nestjs/common';
import { ToolGroupEntity } from '../entities/tool-group.entity';
import { ToolsRepository } from '../repositories/tools.repository';

@Injectable()
export class ToolGroupService {
  constructor(private readonly toolsRepository: ToolsRepository) {}

  async queryToolGroups(): Promise<ToolGroupEntity[]> {
    return this.toolsRepository.findAllGroups();
  }

  async findBySlug(slug: string): Promise<ToolGroupEntity | null> {
    return this.toolsRepository.findGroupBySlug(slug);
  }

  async createToolGroup(data: Partial<ToolGroupEntity>): Promise<ToolGroupEntity> {
    return this.toolsRepository.createGroup(data);
  }
}
