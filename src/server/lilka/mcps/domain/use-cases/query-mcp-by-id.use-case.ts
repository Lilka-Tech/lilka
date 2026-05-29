import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { UUID } from '@/server/shared/types/uuid';
import { McpEntity } from '../entities/mcp.entity';
import { McpRepository } from '../repositories/mcp.repository';

@Injectable()
export class QueryMcpByIdUseCase {
  constructor(
    @InjectPinoLogger(QueryMcpByIdUseCase.name)
    private readonly logger: PinoLogger,
    private readonly mcpRepository: McpRepository,
  ) {}

  async execute(id: UUID): Promise<McpEntity> {
    this.logger.info(`Querying MCP with id ${id}`);

    const mcp = await this.mcpRepository.findById(id);

    this.logger.info(`MCP with id ${id} queried`);

    return mcp;
  }
}
