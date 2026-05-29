import { Injectable } from '@nestjs/common';
import { ToolRegistryAdapter as ToolRegistry } from '@server/lilka/tools/outbound/adapters/tool-registry.adapter';
import { ConnectMcpUseCase } from '@/server/lilka/mcps/domain/use-cases/connect-mcp.use-case';
import { CreateMcpUseCase } from '@/server/lilka/mcps/domain/use-cases/create-mcp.use-case';
import { DeleteMcpUseCase } from '@/server/lilka/mcps/domain/use-cases/delete-mcp.use-case';
import { DisconnectMcpUseCase } from '@/server/lilka/mcps/domain/use-cases/disconnect-mcp.use-case';
import { QueryMcpByIdUseCase } from '@/server/lilka/mcps/domain/use-cases/query-mcp-by-id.use-case';
import { QueryMcpsUseCase } from '@/server/lilka/mcps/domain/use-cases/query-mcps.use-case';
import { UpdateMcpUseCase } from '@/server/lilka/mcps/domain/use-cases/update-mcp.use-case';
import { McpTransport } from '@/server/shared/enums/tools/mcp-transport.enum';
import type { UUID } from '@/server/shared/types/uuid';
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
    private readonly connectMcpUseCase: ConnectMcpUseCase,
    private readonly disconnectMcpUseCase: DisconnectMcpUseCase,
    private readonly workspaceMappers: WorkspaceToolsMappers,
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
        transport: McpTransport;
        command?: string;
        args?: string[];
        url?: string;
        envData?: Record<string, string>;
      }) => {
        const mcp = await this.createMcpUseCase.execute({
          name,
          transport,
          command,
          args,
          url,
          envData,
        });
        return WorkspaceToolResultHelper.build('mcp', 'created', {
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
        transport?: McpTransport;
        command?: string;
        args?: string[];
        url?: string;
        envData?: Record<string, string>;
      }) => {
        const mcp = await this.updateMcpUseCase.execute(id as UUID, {
          name,
          transport,
          command,
          args,
          url,
          envData,
        });
        return WorkspaceToolResultHelper.build('mcp', 'updated', {
          id: mcp.id,
          name: mcp.name,
        });
      },
    );

    this.register('connect_mcp', async ({ id }: { id: string }) => {
      const mcp = await this.connectMcpUseCase.execute(id as UUID);
      return WorkspaceToolResultHelper.build('mcp', 'connected', {
        id: mcp.id,
        name: mcp.name,
        extra: { toolCount: mcp.tools?.length ?? 0 },
      });
    });

    this.register('disconnect_mcp', async ({ id }: { id: string }) => {
      const mcp = await this.disconnectMcpUseCase.execute(id as UUID);
      return WorkspaceToolResultHelper.build('mcp', 'disconnected', {
        id: mcp.id,
        name: mcp.name,
      });
    });

    this.register('delete_mcp', async ({ id }: { id: string }) => {
      const mcp = await this.queryMcpByIdUseCase.execute(id as UUID);
      await this.deleteMcpUseCase.execute(id as UUID);
      return WorkspaceToolResultHelper.build('mcp', 'deleted', {
        id,
        name: mcp.name,
      });
    });
  }
}
