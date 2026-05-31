import { Injectable } from '@nestjs/common';
import { WORKSPACE_TOOL_GROUP } from '@server/lilka/tools/domain/types/tool.types';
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
import { registerTools } from '../register-tool';
import { WorkspaceToolResultHelper } from '../tool-result';
import { WorkspaceToolsMappers } from '../workspace-mappers';

export const MCP_WORKSPACE_TOOL_NAMES = ['list_mcps', 'create_mcp', 'update_mcp', 'connect_mcp', 'disconnect_mcp', 'delete_mcp'] as const;

@Injectable()
export class McpTools {
  constructor(
    private readonly toolRegistry: ToolRegistry,
    private readonly queryMcpsUseCase: QueryMcpsUseCase,
    private readonly queryMcpByIdUseCase: QueryMcpByIdUseCase,
    private readonly createMcpUseCase: CreateMcpUseCase,
    private readonly updateMcpUseCase: UpdateMcpUseCase,
    private readonly deleteMcpUseCase: DeleteMcpUseCase,
    private readonly connectMcpUseCase: ConnectMcpUseCase,
    private readonly disconnectMcpUseCase: DisconnectMcpUseCase,
    private readonly workspaceMappers: WorkspaceToolsMappers,
  ) {}

  registerAll(): void {
    registerTools(this.toolRegistry, [
      {
        name: 'list_mcps',
        group: WORKSPACE_TOOL_GROUP,
        description:
          'List all configured MCP (Model Context Protocol) servers. ' +
          'Returns id, name, transport type (stdio/streamable-http) and discovered tools for each MCP. ' +
          'MCPs provide external tools that can be used by agents after connecting.',
        parametersSchema: { type: 'object', properties: {} },
        execute: async () => {
          const mcps = await this.queryMcpsUseCase.execute();
          return mcps.map((mcp) => this.workspaceMappers.mapMcpSummary(mcp));
        },
      },
      {
        name: 'create_mcp',
        group: WORKSPACE_TOOL_GROUP,
        description:
          'Create a new MCP server configuration without connecting it. Two transport types: ' +
          '"stdio" (runs a local command, e.g. bunx @modelcontextprotocol/server-filesystem) or ' +
          '"streamable-http" (connects to a remote MCP HTTP URL). For stdio, provide command and args. For streamable-http, provide url.',
        parametersSchema: {
          type: 'object',
          properties: {
            name: { type: 'string', description: 'Identifier name for the MCP (e.g. "filesystem", "github")' },
            transport: {
              type: 'string',
              enum: ['stdio', 'streamable-http'],
              description: 'Transport type: "stdio" (local command) or "streamable-http" (remote HTTP)',
            },
            command: { type: 'string', description: 'Command to execute (for stdio). Examples: "bunx", "node"' },
            args: {
              type: 'array',
              items: { type: 'string' },
              description: 'Command arguments (for stdio). Example: ["@modelcontextprotocol/server-filesystem", "/tmp"]',
            },
            url: { type: 'string', description: 'Remote MCP URL (for streamable-http). Example: "https://mcp.example.com/mcp"' },
            envData: {
              type: 'object',
              additionalProperties: { type: 'string' },
              description: 'Environment variables for the process (for stdio). Example: { "API_KEY": "..." }',
            },
          },
          required: ['name', 'transport'],
        },
        execute: async ({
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
          const mcp = await this.createMcpUseCase.execute({ name, transport, command, args, url, envData });
          return WorkspaceToolResultHelper.build('mcp', 'created', { id: mcp.id, name: mcp.name });
        },
      },
      {
        name: 'update_mcp',
        group: WORKSPACE_TOOL_GROUP,
        description: 'Update an existing MCP server configuration. Use list_mcps to find the ID.',
        parametersSchema: {
          type: 'object',
          properties: {
            id: { type: 'string', description: 'ID of the MCP to update' },
            name: { type: 'string', description: 'New name' },
            transport: { type: 'string', enum: ['stdio', 'streamable-http'], description: 'New transport type' },
            command: { type: 'string', description: 'New command (for stdio)' },
            args: { type: 'array', items: { type: 'string' }, description: 'New arguments (for stdio)' },
            url: { type: 'string', description: 'New URL (for streamable-http)' },
            envData: { type: 'object', additionalProperties: { type: 'string' }, description: 'New environment variables' },
          },
          required: ['id'],
        },
        execute: async ({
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
          const mcp = await this.updateMcpUseCase.execute(id as UUID, { name, transport, command, args, url, envData });
          return WorkspaceToolResultHelper.build('mcp', 'updated', { id: mcp.id, name: mcp.name });
        },
      },
      {
        name: 'connect_mcp',
        group: WORKSPACE_TOOL_GROUP,
        description: 'Connect to an MCP server and discover its tools. Use list_mcps to find the ID.',
        parametersSchema: {
          type: 'object',
          properties: { id: { type: 'string', description: 'ID of the MCP to connect' } },
          required: ['id'],
        },
        execute: async ({ id }: { id: string }) => {
          const mcp = await this.connectMcpUseCase.execute(id as UUID);
          return WorkspaceToolResultHelper.build('mcp', 'connected', {
            id: mcp.id,
            name: mcp.name,
            extra: { toolCount: mcp.tools?.length ?? 0 },
          });
        },
      },
      {
        name: 'disconnect_mcp',
        group: WORKSPACE_TOOL_GROUP,
        description: 'Disconnect from an MCP server and remove its discovered tools.',
        parametersSchema: {
          type: 'object',
          properties: { id: { type: 'string', description: 'ID of the MCP to disconnect' } },
          required: ['id'],
        },
        execute: async ({ id }: { id: string }) => {
          const mcp = await this.disconnectMcpUseCase.execute(id as UUID);
          return WorkspaceToolResultHelper.build('mcp', 'disconnected', { id: mcp.id, name: mcp.name });
        },
      },
      {
        name: 'delete_mcp',
        group: WORKSPACE_TOOL_GROUP,
        description: 'Delete an MCP server configuration. Disconnects first if connected. This action is irreversible.',
        parametersSchema: {
          type: 'object',
          properties: { id: { type: 'string', description: 'ID of the MCP to delete' } },
          required: ['id'],
        },
        execute: async ({ id }: { id: string }) => {
          const mcp = await this.queryMcpByIdUseCase.execute(id as UUID);
          await this.deleteMcpUseCase.execute(id as UUID);
          return WorkspaceToolResultHelper.build('mcp', 'deleted', { id, name: mcp.name });
        },
      },
    ]);
  }
}
