import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { ToolGroupEntity } from '../entities/tool-group.entity';
import { ToolRepository } from '../repositories/tool.repository';

@Injectable()
export class CreateToolGroupUseCase {
  constructor(
    private readonly toolsRepository: ToolRepository,
    private readonly logger: PinoLogger,
  ) {}

  async execute(data: Partial<ToolGroupEntity>): Promise<ToolGroupEntity> {
    this.logger.info(`Creating tool group: ${data.slug ?? '<no-slug>'}`);
    const group = await this.toolsRepository.createGroup(data);
    this.logger.info(`Completed creating tool group: ${group.slug}`);
    return group;
  }
}
