import { Injectable, type OnModuleInit } from '@nestjs/common';
import { WarmupMcpConnectionsUseCase } from '../../domain/use-cases/warmup-mcp-connections.use-case';

/**
 * Framework adapter that bridges NestJS lifecycle events to the
 * framework-agnostic {@link WarmupMcpConnectionsUseCase}. Keeping
 * `OnModuleInit` out of the domain layer is required by the hexagonal
 * architecture spec.
 */
@Injectable()
export class McpLifecycleAdapter implements OnModuleInit {
  constructor(private readonly warmupMcpConnectionsUseCase: WarmupMcpConnectionsUseCase) {}

  async onModuleInit(): Promise<void> {
    await this.warmupMcpConnectionsUseCase.execute();
  }
}
