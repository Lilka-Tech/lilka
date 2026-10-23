import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { McpEntity } from '../entities/mcp.entity';
import { McpRepository } from '../repositories/mcp.repository';

@Injectable()
export class QueryMcpsUseCase {
  constructor(
    @InjectPinoLogger(QueryMcpsUseCase.name)
    private readonly logger: PinoLogger,
    private readonly mcpRepository: McpRepository,
  ) {}

  executeCatalog() {
    return this.mcpRepository.findCatalog();
  }

  async execute(): Promise<McpEntity[]> {
    this.logger.info('Querying MCPs');

    const mcps = await this.mcpRepository.findAll();

    this.logger.info(`Found ${mcps.length} MCPs`);

    return mcps;
  }
}
