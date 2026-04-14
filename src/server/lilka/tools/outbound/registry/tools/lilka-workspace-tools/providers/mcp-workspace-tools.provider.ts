import { Injectable } from '@nestjs/common';
import { ToolRegistry } from '@server/lilka/tools/outbound/ports/tool.registry';
import { CreateMcpUseCase } from '@/server/lilka/mcp/domain/use-cases/create-mcp.use-case';
import { DeleteMcpUseCase } from '@/server/lilka/mcp/domain/use-cases/delete-mcp.use-case';
import { QueryMcpByIdUseCase } from '@/server/lilka/mcp/domain/use-cases/query-mcp-by-id.use-case';
import { QueryMcpsUseCase } from '@/server/lilka/mcp/domain/use-cases/query-mcps.use-case';
import { UpdateMcpUseCase } from '@/server/lilka/mcp/domain/use-cases/update-mcp.use-case';
import { BaseWorkspaceTools } from '../workspace-tools.base';
import { WorkspaceToolsMappers } from '../workspace-tools.mappers';
import { WorkspaceToolResultHelper } from './workspace-tool-result.helper';

@Injectable()
export class McpWorkspaceTools extends BaseWorkspaceTools {
  constructor(
    protected readonly toolRegistry: ToolRegistry,
    private readonly queryMcpsUseCase: QueryMcpsUseCase,
    private readonly queryMcpByIdUseCase: QueryMcpByIdUseCase,
    private readonly createMcpUseCase: CreateMcpUseCase,
    private readonly updateMcpUseCase: UpdateMcpUseCase,
    private readonly deleteMcpUseCase: DeleteMcpUseCase,
    private readonly workspaceMappers: WorkspaceToolsMappers,
    private readonly resultHelper: WorkspaceToolResultHelper,
  ) {
    super(toolRegistry);
  }

  registerAll(): void {
    this.register('list_mcps', async () => {
      const mcps = await this.queryMcpsUseCase.execute();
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
        const { mcp } = await this.createMcpUseCase.execute({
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
        const { mcp } = await this.updateMcpUseCase.execute({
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
      const mcp = await this.queryMcpByIdUseCase.execute(id);
      await this.deleteMcpUseCase.execute(id);
      return this.resultHelper.build('mcp', 'deleted', {
        id,
        name: mcp?.name,
      });
    });
  }
}
