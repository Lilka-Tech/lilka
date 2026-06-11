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
          'Enumerate all configured Model Context Protocol (MCP) server configurations. ' +
          'Returns administrative details including ID, name, transport type, and a list of discovered tools. ' +
          'MCPs are standardized interfaces that allow agents to access external systems and tools dynamically.',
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
          'Define a new MCP server configuration. MCPs extend agent capabilities by providing access to external tools and resources. ' +
          'Supports two transport mechanisms: ' +
          '1. "stdio": Spawns a local process (e.g., using bunx or node). Requires command, args, and optional envData. ' +
          '2. "streamable-http": Connects to a remote HTTP endpoint. Requires a valid URL. ' +
          'Note: Created configurations are inactive until connect_mcp is called.',
        parametersSchema: {
          type: 'object',
          properties: {
            name: { type: 'string', description: 'Unique alias for the MCP server (e.g., "GitHubTools", "LocalFilesystem").' },
            transport: {
              type: 'string',
              enum: ['stdio', 'streamable-http'],
              description: 'Communication protocol for the MCP server.',
            },
            command: { type: 'string', description: 'Executable command for stdio transport (e.g., "bunx").' },
            args: {
              type: 'array',
              items: { type: 'string' },
              description: 'CLI arguments for the stdio command (e.g., ["@modelcontextprotocol/server-github"]).',
            },
            url: { type: 'string', description: 'Destination endpoint for streamable-http transport.' },
            envData: {
              type: 'object',
              additionalProperties: { type: 'string' },
              description: 'Environment variables for stdio processes (e.g., API keys, secrets).',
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
        description:
          'Modify the settings of an existing MCP server configuration. ' +
          'Use this to rotate API keys in envData, update server URLs, or change CLI arguments. ' +
          'Updating a connected MCP may require a reconnect to apply changes.',
        parametersSchema: {
          type: 'object',
          properties: {
            id: { type: 'string', description: 'The unique identifier (UUID) of the MCP to update.' },
            name: { type: 'string', description: 'Updated alias.' },
            transport: { type: 'string', enum: ['stdio', 'streamable-http'], description: 'Updated protocol.' },
            command: { type: 'string', description: 'Updated executable.' },
            args: { type: 'array', items: { type: 'string' }, description: 'Updated arguments.' },
            url: { type: 'string', description: 'Updated remote URL.' },
            envData: { type: 'object', additionalProperties: { type: 'string' }, description: 'Updated environment variables.' },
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
        description:
          'Establish a live connection to an MCP server. ' +
          'Upon successful connection, Lilka discovers all tools exported by the server and makes them available to agents. ' +
          'Check the output for the number of newly available tools.',
        parametersSchema: {
          type: 'object',
          properties: { id: { type: 'string', description: 'The unique identifier of the MCP to activate.' } },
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
        description:
          'Terminate an active MCP connection. ' +
          'Disconnecting removes all associated tools from the workspace registry, preventing further agent access.',
        parametersSchema: {
          type: 'object',
          properties: { id: { type: 'string', description: 'The unique identifier of the MCP to deactivate.' } },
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
        description:
          'Permanently delete an MCP configuration. ' +
          'Automatically handles disconnection if the server is active. ' +
          'This action is destructive and removes all connection metadata.',
        parametersSchema: {
          type: 'object',
          properties: { id: { type: 'string', description: 'The unique identifier of the MCP to remove.' } },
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
