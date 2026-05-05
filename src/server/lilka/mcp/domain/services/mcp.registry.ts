import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { Injectable, type OnApplicationShutdown } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { ToolRegistryContract } from '../contracts/tool-registry.contract';
import { McpEntity } from '../entities/mcp.entity';

const MCP_CONNECTION_TIMEOUT_MS = 30_000;
const MCP_IDLE_TIMEOUT_MS = 5 * 60 * 1000;
const MCP_TOOL_GROUP = 'mcp';

@Injectable()
export class McpRegistry implements OnApplicationShutdown {
  private readonly clients = new Map<string, Client>();
  private readonly registeredTools = new Map<string, string[]>();
  private readonly connecting = new Map<string, Promise<void>>();
  private readonly idleTimeouts = new Map<string, NodeJS.Timeout>();

  constructor(
    private readonly toolRegistry: ToolRegistryContract,
    private readonly logger: PinoLogger,
  ) {}

  async connectMcp(mcp: McpEntity): Promise<void> {
    const inFlight = this.connecting.get(mcp.id);
    if (inFlight) {
      return inFlight;
    }

    const connectPromise = this.performConnect(mcp).finally(() => {
      this.connecting.delete(mcp.id);
    });
    this.connecting.set(mcp.id, connectPromise);
    return connectPromise;
  }

  private async performConnect(mcp: McpEntity): Promise<void> {
    if (this.clients.has(mcp.id)) {
      this.disconnectMcp(mcp.id);
    }

    const transport = this.createTransport(mcp);
    if (!transport) return;

    const client = new Client({ name: 'lilka-coworker', version: '1.0.0' }, { capabilities: {} });

    let connectionTimeout: NodeJS.Timeout | undefined;

    try {
      await Promise.race([
        client.connect(transport),
        new Promise<never>((_, reject) => {
          connectionTimeout = setTimeout(() => reject(new Error('MCP connection timeout')), MCP_CONNECTION_TIMEOUT_MS);
        }),
      ]);

      if (connectionTimeout) {
        clearTimeout(connectionTimeout);
      }

      this.clients.set(mcp.id, client);
      await this.registerMcpTools(mcp, client);
    } catch (err) {
      if (connectionTimeout) {
        clearTimeout(connectionTimeout);
      }

      this.logger.error(`Failed to connect MCP ${mcp.name}`, err);
      client.close().catch(() => {});
      throw err;
    }
  }

  disconnectMcp(id: string) {
    const timeout = this.idleTimeouts.get(id);
    if (timeout) {
      clearTimeout(timeout);
      this.idleTimeouts.delete(id);
    }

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

  onApplicationShutdown(): void {
    for (const id of Array.from(this.clients.keys())) {
      this.disconnectMcp(id);
    }

    for (const timeout of this.idleTimeouts.values()) {
      clearTimeout(timeout);
    }
    this.idleTimeouts.clear();
  }

  private refreshIdleTimeout(id: string) {
    const existing = this.idleTimeouts.get(id);
    if (existing) clearTimeout(existing);

    const timeout = setTimeout(() => {
      this.logger.info({ mcpId: id }, 'MCP connection idle timeout reached, disconnecting');
      this.disconnectMcp(id);
    }, MCP_IDLE_TIMEOUT_MS);

    this.idleTimeouts.set(id, timeout);
  }

  private createTransport(mcp: McpEntity): StdioClientTransport | StreamableHTTPClientTransport | null {
    if (mcp.transport === 'stdio' && mcp.command) {
      const args = mcp.args || [];
      const env = { ...process.env, ...(mcp.envData || {}) } as Record<string, string>;
      return new StdioClientTransport({ command: mcp.command, args, env });
    }

    if (mcp.transport === 'sse' && mcp.url) {
      const url = new URL(mcp.url);
      return new StreamableHTTPClientTransport(url);
    }

    this.logger.error(`Invalid config for MCP ${mcp.name}`);
    return null;
  }

  private async registerMcpTools(mcp: McpEntity, client: Client): Promise<void> {
    const toolsResult = await client.listTools();
    const tools = toolsResult.tools || [];
    const addedToolNames: string[] = [];

    for (const mcpTool of tools) {
      const uniqueToolName = `${mcp.name.toLowerCase().replace(/[^a-z0-9]/g, '_')}_${mcpTool.name}`;

      this.toolRegistry.register(uniqueToolName, {
        name: uniqueToolName,
        description: mcpTool.description || `Tool ${mcpTool.name} from ${mcp.name} MCP`,
        group: MCP_TOOL_GROUP,
        parametersSchema: mcpTool.inputSchema || { type: 'object', properties: {} },
        execute: async (args: Record<string, unknown>, abortSignal?: AbortSignal) => {
          this.refreshIdleTimeout(mcp.id);
          const result = await client.callTool(
            {
              name: mcpTool.name,
              arguments: args,
            },
            undefined,
            { signal: abortSignal },
          );
          return result.content;
        },
      });
      addedToolNames.push(uniqueToolName);
    }

    this.registeredTools.set(mcp.id, addedToolNames);
    this.refreshIdleTimeout(mcp.id);
    this.logger.info(`Connected ${mcp.name} offering ${tools.length} tools: ${addedToolNames.join(', ')}`);
  }
}
