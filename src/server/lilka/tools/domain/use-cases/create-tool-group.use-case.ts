import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { ToolGroupEntity } from '../entities/tool-group.entity';
import { ToolsRepository } from '../repositories/tools.repository';

@Injectable()
export class CreateToolGroupUseCase {
  constructor(
    private readonly toolsRepository: ToolsRepository,
    private readonly logger: PinoLogger,
  ) {}

  async execute(data: Partial<ToolGroupEntity>): Promise<ToolGroupEntity> {
    this.logger.info(`Creating tool group: ${data.slug ?? '<no-slug>'}`);
    return this.toolsRepository.createGroup(data);
  }
}
