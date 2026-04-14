import { Injectable, type OnModuleInit } from '@nestjs/common';
import { McpService } from '../../domain/services/mcp.service';

/**
 * Framework adapter that bridges NestJS lifecycle events to the
 * framework-agnostic {@link McpService}. Keeping `OnModuleInit` out of the
 * domain layer is required by the hexagonal architecture spec.
 */
@Injectable()
export class McpLifecycleAdapter implements OnModuleInit {
  constructor(private readonly mcpService: McpService) {}

  async onModuleInit(): Promise<void> {
    await this.mcpService.warmupConnections();
  }
}
