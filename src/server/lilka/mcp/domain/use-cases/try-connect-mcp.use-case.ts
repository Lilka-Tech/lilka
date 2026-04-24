import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import type { McpConnectResult } from '../dtos/mcp.dto';
import { McpEntity } from '../entities/mcp.entity';
import { McpRegistry } from '../services/mcp.registry';

@Injectable()
export class TryConnectMcpUseCase {
  constructor(
    private readonly mcpRegistry: McpRegistry,
    private readonly logger: PinoLogger,
  ) {}

  async execute(mcp: McpEntity): Promise<McpConnectResult> {
    try {
      await this.mcpRegistry.connectMcp(mcp);
      return { success: true };
    } catch (err) {
      const error = err instanceof Error ? err.message : String(err);
      this.logger.error(`MCP connect failed for ${mcp.name}: ${error}`);
      return { success: false, error };
    }
  }
}
