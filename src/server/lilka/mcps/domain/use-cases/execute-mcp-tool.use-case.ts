import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { redactSecrets } from '@/server/shared/helpers/log-redaction.helper';
import { assertGenerationAllowed } from '@/server/shared/modules/ai/generation-execution-policy';
import type { UUID } from '@/server/shared/types/uuid';
import { McpConnectionContract } from '../contracts/mcp-connection.contract';
import { McpToolRepository } from '../repositories/mcp-tool.repository';

@Injectable()
export class ExecuteMcpToolUseCase {
  constructor(
    @InjectPinoLogger(ExecuteMcpToolUseCase.name)
    private readonly logger: PinoLogger,
    private readonly mcpToolRepository: McpToolRepository,
    private readonly mcpConnection: McpConnectionContract,
  ) {}

  async execute(name: string, args: Record<string, unknown>, abortSignal?: AbortSignal, mcpId?: string): Promise<unknown> {
    if (!this.mcpConnection?.canExecuteWithoutGeneration) assertGenerationAllowed('opaque_mcp_tool');
    this.logger.info(`Executing MCP tool ${name}`);
    const tool = mcpId ? await this.mcpToolRepository.findByName(name, mcpId) : await this.mcpToolRepository.findByName(name);
    if (!tool) {
      this.logger.info(`MCP tool ${name} not found`);
      return { success: false, code: 'MCP_TOOL_NOT_FOUND', error: `MCP tool "${name}" not found` };
    }

    const unavailable = this.unavailableReason(name, tool.mcpId, tool.sourceName);
    if (unavailable) return unavailable;
    return this.call(name, tool.mcpId, tool.sourceName, args, abortSignal);
  }

  private unavailableReason(name: string, mcpId: UUID, sourceName: string): { success: false; code: string; error: string } | null {
    if (!this.mcpConnection.canExecuteWithoutGeneration?.(mcpId, sourceName)) assertGenerationAllowed('opaque_mcp_tool');
    if (this.mcpConnection.isConnected(mcpId)) return null;
    this.logger.info(`MCP ${mcpId} is not connected`);
    return { success: false, code: 'MCP_SERVER_DISCONNECTED', error: `MCP server for tool "${name}" is not connected` };
  }

  private async call(name: string, mcpId: UUID, sourceName: string, args: Record<string, unknown>, abortSignal?: AbortSignal): Promise<unknown> {
    try {
      const result = await this.mcpConnection.callTool(mcpId, sourceName, args, abortSignal);
      this.logger.info(`MCP tool ${name} executed`);
      return result;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      const safeMessage = redactSecrets(message);
      this.logger.error(`MCP tool ${name} execution failed: ${safeMessage}`);
      return { success: false, code: 'MCP_TOOL_EXECUTION_FAILED', error: `Execution error: ${safeMessage}` };
    }
  }
}
