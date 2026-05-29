import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { DeepPartial } from 'typeorm';
import { McpEntity } from '../entities/mcp.entity';
import { McpRepository } from '../repositories/mcp.repository';

@Injectable()
export class CreateMcpUseCase {
  constructor(
    @InjectPinoLogger(CreateMcpUseCase.name)
    private readonly logger: PinoLogger,
    private readonly mcpRepository: McpRepository,
  ) {}

  async execute(data: DeepPartial<McpEntity>): Promise<McpEntity> {
    this.logger.info(`Creating MCP with name ${data.name}`);

    const saved = await this.mcpRepository.create(data);

    this.logger.info(`MCP with id ${saved.id} created`);

    return saved;
  }
}
