import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { McpEntity } from '../entities/mcp.entity';
import { McpRepository } from '../repositories/mcp.repository';

@Injectable()
export class QueryMcpsUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly mcpRepository: McpRepository,
  ) {}

  async execute(): Promise<McpEntity[]> {
    this.logger.info('Querying MCPs');

    const mcps = await this.mcpRepository.findAll();

    this.logger.info(`Found ${mcps.length} MCPs`);

    return mcps;
  }
}
