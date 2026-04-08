import { Injectable } from '@nestjs/common';
import { McpService } from '@/server/modules/lilka/mcp/domain/services/mcp.service';
import { McpRegistry } from '@/server/modules/lilka/mcp/domain/services/mcp.registry';
import { mapMcpSummary } from '../workspace-tools.mappers';
import { ToolRegistry } from '../../../../ports/tool.registry';
import { BaseWorkspaceTools } from '../workspace-tools.base';

@Injectable()
export class McpWorkspaceTools extends BaseWorkspaceTools {
  constructor(
    protected readonly toolRegistry: ToolRegistry,
    private readonly mcpService: McpService,
    private readonly mcpRegistry: McpRegistry,
  ) {
    super(toolRegistry);
  }

  registerAll(): void {
    this.register('list_mcps', async () => {
      const mcps = await this.mcpService.queryMcps();
      return mcps.map(mapMcpSummary);
    });

    this.register('create_mcp', async ({ name, transport, command, args, url, envData }: { name: string; transport: 'stdio' | 'sse'; command?: string; args?: string[]; url?: string; envData?: Record<string, string> }) => {
      const mcp = await this.mcpService.createMcp({ name, transport, command, args, url, envData });
      await this.mcpRegistry.connectMcp(mcp);
      return { success: true, entity: 'mcp', action: 'created', id: mcp.id, name: mcp.name };
    });

    this.register('update_mcp', async ({ id, name, transport, command, args, url, envData }: { id: string; name?: string; transport?: 'stdio' | 'sse'; command?: string; args?: string[]; url?: string; envData?: Record<string, string> }) => {
      const mcp = await this.mcpService.updateMcp({ id, name, transport, command, args, url, envData });
      return { success: true, entity: 'mcp', action: 'updated', id: mcp?.id, name: mcp?.name };
    });

    this.register('delete_mcp', async ({ id }: { id: string }) => {
      const mcp = await this.mcpService.queryMcpById(id);
      this.mcpRegistry.disconnectMcp(id);
      await this.mcpService.deleteMcp(id);
      return { success: true, entity: 'mcp', action: 'deleted', id, name: mcp?.name };
    });
  }
}
