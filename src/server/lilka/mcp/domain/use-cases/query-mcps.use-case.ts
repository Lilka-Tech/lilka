import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { McpEntity } from '../entities/mcp.entity';
import { McpRepository } from '../repositories/mcp.repository';

@Injectable()
export class QueryMcpsUseCase {
  constructor(
    private readonly mcpRepository: McpRepository,
    private readonly logger: PinoLogger,
  ) {}

  async execute(): Promise<McpEntity[]> {
    this.logger.info('Fetching all MCPs');
    return this.mcpRepository.findAll();
  }
}
