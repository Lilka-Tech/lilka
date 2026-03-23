import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { Injectable, Logger } from '@nestjs/common';
import { ToolRegistry } from '@/server/modules/tools/outbound/ports/tool.registry';
import { McpEntity } from '../entities/mcp.entity';

@Injectable()
export class McpRegistry {
  private readonly logger = new Logger(McpRegistry.name);
  private readonly clients = new Map<string, Client>();
  private readonly registeredTools = new Map<string, string[]>();

  constructor(private readonly toolRegistry: ToolRegistry) {}

  async connectMcp(mcp: McpEntity) {
    if (this.clients.has(mcp.id)) {
      this.disconnectMcp(mcp.id);
    }

    let transport: StdioClientTransport | StreamableHTTPClientTransport;

    if (mcp.transport === 'stdio' && mcp.command) {
      const args = mcp.args || [];
      const env = { ...process.env, ...(mcp.envData || {}) } as Record<string, string>;
      transport = new StdioClientTransport({ command: mcp.command, args, env });
    } else if (mcp.transport === 'sse' && mcp.url) {
      const url = new URL(mcp.url);
      transport = new StreamableHTTPClientTransport(url);
    } else {
      this.logger.error(`Invalid config for MCP ${mcp.name}`);
      return;
    }

    const client = new Client({ name: 'lilka-coworker', version: '1.0.0' }, { capabilities: {} });

    try {
      await client.connect(transport);
      this.clients.set(mcp.id, client);

      const toolsResult = await client.listTools();
      const tools = toolsResult.tools || [];
      const addedToolNames: string[] = [];

      for (const mcpTool of tools) {
        const uniqueToolName = `${mcp.name.toLowerCase().replace(/[^a-z0-9]/g, '_')}_${mcpTool.name}`;

        this.toolRegistry.register(uniqueToolName, {
          name: uniqueToolName,
          description: mcpTool.description || `Tool ${mcpTool.name} from ${mcp.name} MCP`,
          parametersSchema: mcpTool.inputSchema || { type: 'object', properties: {} },
          execute: async (args: any) => {
            const result = await client.callTool({
              name: mcpTool.name,
              arguments: args,
            });
            return result.content;
          },
        });
        addedToolNames.push(uniqueToolName);
      }

      this.registeredTools.set(mcp.id, addedToolNames);
      this.logger.log(`Connected ${mcp.name} offering ${tools.length} tools`);
    } catch (err) {
      this.logger.error(`Failed to connect MCP ${mcp.name}`, err);
    }
  }

  disconnectMcp(id: string) {
    const client = this.clients.get(id);
    if (client) {
      const toolNames = this.registeredTools.get(id) || [];
      for (const tName of toolNames) {
        this.toolRegistry.unregister(tName);
      }
      this.registeredTools.delete(id);

      client.close().catch(() => {});
      this.clients.delete(id);
    }
  }
}
