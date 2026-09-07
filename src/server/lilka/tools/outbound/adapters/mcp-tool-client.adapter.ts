import { Injectable } from '@nestjs/common';
import { ExecuteMcpToolUseCase } from '@/server/lilka/mcps/domain/use-cases/execute-mcp-tool.use-case';
import { QueryMcpToolsUseCase } from '@/server/lilka/mcps/domain/use-cases/query-mcp-tools.use-case';
import { McpToolClientContract, type McpToolDescriptor } from '../../domain/contracts/mcp-tool-client.contract';

@Injectable()
export class McpToolClientAdapter extends McpToolClientContract {
  constructor(
    private readonly queryMcpToolsUseCase: QueryMcpToolsUseCase,
    private readonly executeMcpToolUseCase: ExecuteMcpToolUseCase,
  ) {
    super();
  }

  async listTools(mcpNames: string[]): Promise<McpToolDescriptor[]> {
    return this.queryMcpToolsUseCase.execute(mcpNames);
  }

  async executeTool(name: string, args: Record<string, unknown>, abortSignal?: AbortSignal, mcpId?: string): Promise<unknown> {
    return mcpId
      ? this.executeMcpToolUseCase.execute(name, args, abortSignal, mcpId)
      : this.executeMcpToolUseCase.execute(name, args, abortSignal);
  }
}
