import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { QueryMcpsUseCase } from './query-mcps.use-case';
import { TryConnectMcpUseCase } from './try-connect-mcp.use-case';

@Injectable()
export class WarmupMcpConnectionsUseCase {
  constructor(
    private readonly queryMcpsUseCase: QueryMcpsUseCase,
    private readonly tryConnectMcpUseCase: TryConnectMcpUseCase,
    private readonly logger: PinoLogger,
  ) {}

  async execute(): Promise<void> {
    this.logger.info('Warming up all MCP connections');
    const mcps = await this.queryMcpsUseCase.execute();
    for (const mcp of mcps) {
      await this.tryConnectMcpUseCase.execute(mcp);
    }
    this.logger.info(`Completed warming up ${mcps.length} MCP connections`);
  }
}
