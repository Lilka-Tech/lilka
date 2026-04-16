import { Injectable, type OnModuleInit } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { WarmupMcpConnectionsUseCase } from '../../domain/use-cases/warmup-mcp-connections.use-case';

/**
 * Framework adapter that bridges NestJS lifecycle events to the
 * framework-agnostic {@link WarmupMcpConnectionsUseCase}. Keeping
 * `OnModuleInit` out of the domain layer is required by the hexagonal
 * architecture spec.
 */
@Injectable()
export class McpLifecycleAdapter implements OnModuleInit {
  constructor(
    private readonly logger: PinoLogger,
    private readonly warmupMcpConnectionsUseCase: WarmupMcpConnectionsUseCase,
  ) {}

  async onModuleInit(): Promise<void> {
    this.logger.info(`input=`);
    try {
      await this.warmupMcpConnectionsUseCase.execute();
      this.logger.info(`completed`);
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      this.logger.error(`error=${error.message}`);
    }
  }
}
