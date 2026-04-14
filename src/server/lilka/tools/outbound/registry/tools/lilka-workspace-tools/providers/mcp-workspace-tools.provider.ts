import { Injectable } from '@nestjs/common';
import { ToolRegistry } from '@server/lilka/tools/outbound/ports/tool.registry';
import { McpRegistry } from '@/server/lilka/mcp/domain/services/mcp.registry';
import { McpService } from '@/server/lilka/mcp/domain/services/mcp.service';
import { BaseWorkspaceTools } from '../workspace-tools.base';
import { WorkspaceToolsMappers } from '../workspace-tools.mappers';
import { WorkspaceToolResultHelper } from './workspace-tool-result.helper';

@Injectable()
export class McpWorkspaceTools extends BaseWorkspaceTools {
  constructor(
    protected readonly toolRegistry: ToolRegistry,
    private readonly mcpService: McpService,
    private readonly mcpRegistry: McpRegistry,
    private readonly workspaceMappers: WorkspaceToolsMappers,
    private readonly resultHelper: WorkspaceToolResultHelper,
  ) {
    super(toolRegistry);
  }

  registerAll(): void {
    this.register('list_mcps', async () => {
      const mcps = await this.mcpService.queryMcps();
      return mcps.map((mcp) => this.workspaceMappers.mapMcpSummary(mcp));
    });

    this.register(
      'create_mcp',
      async ({
        name,
        transport,
        command,
        args,
        url,
        envData,
      }: {
        name: string;
        transport: 'stdio' | 'sse';
        command?: string;
        args?: string[];
        url?: string;
        envData?: Record<string, string>;
      }) => {
        const { mcp } = await this.mcpService.createMcp({
          name,
          transport,
          command,
          args,
          url,
          envData,
        });
        return this.resultHelper.build('mcp', 'created', {
          id: mcp.id,
          name: mcp.name,
        });
      },
    );

    this.register(
      'update_mcp',
      async ({
        id,
        name,
        transport,
        command,
        args,
        url,
        envData,
      }: {
        id: string;
        name?: string;
        transport?: 'stdio' | 'sse';
        command?: string;
        args?: string[];
        url?: string;
        envData?: Record<string, string>;
      }) => {
        const { mcp } = await this.mcpService.updateMcp({
          id,
          name,
          transport,
          command,
          args,
          url,
          envData,
        });
        return this.resultHelper.build('mcp', 'updated', {
          id: mcp?.id,
          name: mcp?.name,
        });
      },
    );

    this.register('delete_mcp', async ({ id }: { id: string }) => {
      const mcp = await this.mcpService.queryMcpById(id);
      this.mcpRegistry.disconnectMcp(id);
      await this.mcpService.deleteMcp(id);
      return this.resultHelper.build('mcp', 'deleted', {
        id,
        name: mcp?.name,
      });
    });
  }
}
