import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { redactSecrets } from '@/server/shared/helpers/log-redaction.helper';
import { assertSystem2Allowed } from '@/server/shared/modules/ai/system2-execution-policy';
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
    if (!this.mcpConnection?.canExecuteWithoutGeneration) assertSystem2Allowed('opaque_mcp_tool');
    this.logger.info(`Executing MCP tool ${name}`);

    const tool = mcpId ? await this.mcpToolRepository.findByName(name, mcpId) : await this.mcpToolRepository.findByName(name);
    if (!tool) {
      this.logger.info(`MCP tool ${name} not found`);
      return { error: `MCP tool "${name}" not found` };
    }

    if (!this.mcpConnection.canExecuteWithoutGeneration?.(tool.mcpId, tool.sourceName)) assertSystem2Allowed('opaque_mcp_tool');

    if (!this.mcpConnection.isConnected(tool.mcpId)) {
      this.logger.info(`MCP ${tool.mcpId} is not connected`);
      return { error: `MCP server for tool "${name}" is not connected` };
    }

    try {
      const result = await this.mcpConnection.callTool(tool.mcpId, tool.sourceName, args, abortSignal);
      this.logger.info(`MCP tool ${name} executed`);
      return result;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      const safeMessage = redactSecrets(message);
      this.logger.error(`MCP tool ${name} execution failed: ${safeMessage}`);
      return { error: `Execution error: ${safeMessage}` };
    }
  }
}
