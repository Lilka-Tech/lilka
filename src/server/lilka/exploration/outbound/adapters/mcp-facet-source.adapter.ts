import { Injectable, Optional } from '@nestjs/common';
import type { McpEntity } from '@/server/lilka/mcps/domain/entities/mcp.entity';
import { McpRepository } from '@/server/lilka/mcps/domain/repositories/mcp.repository';
import { ExecuteMcpToolUseCase } from '@/server/lilka/mcps/domain/use-cases/execute-mcp-tool.use-case';
import { QueryMcpToolsUseCase } from '@/server/lilka/mcps/domain/use-cases/query-mcp-tools.use-case';
import { McpFacetSourceContract, type McpFacetToolDescriptor } from '../../domain/contracts/mcp-facet-source.contract';

@Injectable()
export class McpFacetSourceAdapter extends McpFacetSourceContract {
  constructor(
    private readonly queryMcpToolsUseCase: QueryMcpToolsUseCase,
    private readonly executeMcpToolUseCase: ExecuteMcpToolUseCase,
    @Optional() private readonly mcpRepository?: McpRepository,
  ) {
    super();
  }

  async listPermittedTools(permittedMcpNames: readonly string[]): Promise<McpFacetToolDescriptor[]> {
    if (permittedMcpNames.length === 0) return [];
    const tools = await this.queryMcpToolsUseCase.execute([...permittedMcpNames]);
    const mcpById = new Map<string, McpEntity>();
    if (this.mcpRepository) {
      const mcps = await this.mcpRepository.findAll().catch(() => []);
      for (const mcp of mcps) {
        mcpById.set(mcp.id, mcp);
      }
    }
    return tools.map((tool) => {
      const owner = mcpById.get(tool.mcpId);
      return {
        mcpId: tool.mcpId,
        mcpName: owner?.name ?? tool.group,
        name: tool.name,
        sourceName: tool.sourceName,
        description: tool.description,
        parametersSchema: (tool.parametersSchema ?? {}) as Record<string, unknown>,
        explorationProfile: owner?.explorationProfile ?? null,
      };
    });
  }

  executeTool(name: string, args: Record<string, unknown>, signal?: AbortSignal, mcpId?: string): Promise<unknown> {
    return mcpId ? this.executeMcpToolUseCase.execute(name, args, signal, mcpId) : this.executeMcpToolUseCase.execute(name, args, signal);
  }
}
