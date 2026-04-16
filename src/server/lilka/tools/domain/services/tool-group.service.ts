import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { ToolGroupEntity } from '../entities/tool-group.entity';
import { ToolRepository } from '../repositories/tool.repository';

@Injectable()
export class ToolGroupService {
  constructor(
    private readonly logger: PinoLogger,
    private readonly toolsRepository: ToolRepository,
  ) {}

  async queryToolGroups(): Promise<ToolGroupEntity[]> {
    this.logger.info('Querying all tool groups');
    return this.toolsRepository.findAllGroups();
  }

  async findBySlug(slug: string): Promise<ToolGroupEntity | null> {
    this.logger.info(`Finding tool group by slug: ${slug}`);
    return this.toolsRepository.findGroupBySlug(slug);
  }

  async createToolGroup(data: Partial<ToolGroupEntity>): Promise<ToolGroupEntity> {
    this.logger.info(`Creating tool group: ${data.name}`);
    return this.toolsRepository.createGroup(data);
  }
}
