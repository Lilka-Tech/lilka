import type { ToolDefinition } from '@server/lilka/tools/domain/dtos/tool.dto';
import { WORKSPACE_TOOL_GROUP } from '@server/lilka/tools/domain/dtos/tool.dto';

export const mcpTools: Record<string, Omit<ToolDefinition, 'execute'>> = {
  list_mcps: {
    name: 'list_mcps',
    group: WORKSPACE_TOOL_GROUP,
    description:
      'List all configured MCP (Model Context Protocol) servers. ' +
      'Returns id, name, transport type (stdio/sse) and connection of each MCP. ' +
      'MCPs provide external tools that can be used by agents.',
    parametersSchema: {
      type: 'object',
      properties: {},
    },
  },

  create_mcp: {
    name: 'create_mcp',
    group: WORKSPACE_TOOL_GROUP,
    description:
      'Create and connect a new MCP server. Two transport types: ' +
      '"stdio" (runs a local command, e.g. bunx @modelcontextprotocol/server-filesystem) or ' +
      '"sse" (connects to an HTTP URL). For stdio, provide command and args. For sse, provide url.',
    parametersSchema: {
      type: 'object',
      properties: {
        name: {
          type: 'string',
          description: 'Identifier name for the MCP (e.g. "filesystem", "github")',
        },
        transport: {
          type: 'string',
          enum: ['stdio', 'sse'],
          description: 'Transport type: "stdio" (local command) or "sse" (HTTP)',
        },
        command: {
          type: 'string',
          description: 'Command to execute (for stdio). Examples: "bunx", "node"',
        },
        args: {
          type: 'array',
          items: { type: 'string' },
          description: 'Command arguments (for stdio). Example: ["@modelcontextprotocol/server-filesystem", "/tmp"]',
        },
        url: {
          type: 'string',
          description: 'SSE server URL (for sse). Example: "http://localhost:3001/sse"',
        },
        envData: {
          type: 'object',
          additionalProperties: { type: 'string' },
          description: 'Environment variables for the process (for stdio). Example: { "API_KEY": "..." }',
        },
      },
      required: ['name', 'transport'],
    },
  },

  update_mcp: {
    name: 'update_mcp',
    group: WORKSPACE_TOOL_GROUP,
    description: 'Update an existing MCP server. Use list_mcps to find the ID.',
    parametersSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'ID of the MCP to update' },
        name: { type: 'string', description: 'New name' },
        transport: {
          type: 'string',
          enum: ['stdio', 'sse'],
          description: 'New transport type',
        },
        command: { type: 'string', description: 'New command (for stdio)' },
        args: {
          type: 'array',
          items: { type: 'string' },
          description: 'New arguments (for stdio)',
        },
        url: { type: 'string', description: 'New URL (for sse)' },
        envData: {
          type: 'object',
          additionalProperties: { type: 'string' },
          description: 'New environment variables',
        },
      },
      required: ['id'],
    },
  },

  delete_mcp: {
    name: 'delete_mcp',
    group: WORKSPACE_TOOL_GROUP,
    description: 'Disconnect and delete an MCP server. Removes every tool registered by the MCP. This action is irreversible.',
    parametersSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'ID of the MCP to delete' },
      },
      required: ['id'],
    },
  },
};
