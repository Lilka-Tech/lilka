import { Injectable, InternalServerErrorException, type OnApplicationShutdown } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { isRemoteMcpTransport, McpTransport } from '@/server/shared/enums/tools/mcp-transport.enum';
import { lazyModule } from '@/server/shared/helpers/lazy-module.helper';
import type { UUID } from '@/server/shared/types/uuid';
import { McpConnectionContract, type McpDiscoveredTool } from '../../domain/contracts/mcp-connection.contract';
import { McpEntity } from '../../domain/entities/mcp.entity';
import { McpSecurityPolicyService } from '../../domain/services/mcp-security-policy.service';
import { PluginMcpSecretResolverService } from '../../domain/services/plugin-mcp-secret-resolver.service';

const MCP_CONNECTION_TIMEOUT_MS = 30_000;
const loadMcpRuntime = lazyModule(async () => {
  const [client, stdio, http] = await Promise.all([
    import('@modelcontextprotocol/sdk/client/index.js'),
    import('@modelcontextprotocol/sdk/client/stdio.js'),
    import('@modelcontextprotocol/sdk/client/streamableHttp.js'),
  ]);
  return { Client: client.Client, StdioClientTransport: stdio.StdioClientTransport, StreamableHTTPClientTransport: http.StreamableHTTPClientTransport };
});
type McpRuntime = Awaited<ReturnType<typeof loadMcpRuntime>>;
type McpClient = InstanceType<McpRuntime['Client']>;
type McpClientTransport = InstanceType<McpRuntime['StdioClientTransport']> | InstanceType<McpRuntime['StreamableHTTPClientTransport']>;

@Injectable()
export class McpConnectionAdapter implements McpConnectionContract, OnApplicationShutdown {
  private readonly clients = new Map<string, McpClient>();
  private readonly connecting = new Map<string, Promise<McpDiscoveredTool[]>>();

  constructor(
    @InjectPinoLogger(McpConnectionAdapter.name)
    private readonly logger: PinoLogger,
    private readonly securityPolicy: McpSecurityPolicyService,
    private readonly pluginSecrets: PluginMcpSecretResolverService,
  ) {}

  async connect(mcp: McpEntity): Promise<McpDiscoveredTool[]> {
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

  async disconnect(mcpId: UUID): Promise<void> {
    this.logger.info({ mcpId }, 'Disconnecting MCP');

    const client = this.clients.get(mcpId);
    if (!client) {
      this.logger.info({ mcpId }, 'MCP already disconnected');
      return;
    }

    this.clients.delete(mcpId);
    await client.close().catch(() => {});

    this.logger.info({ mcpId }, 'MCP disconnected');
  }

  isConnected(mcpId: UUID): boolean {
    return this.clients.has(mcpId);
  }

  async callTool(mcpId: UUID, sourceName: string, args: Record<string, unknown>, abortSignal?: AbortSignal): Promise<unknown> {
    this.logger.info({ mcpId, sourceName }, 'Calling MCP tool');

    const client = this.clients.get(mcpId);
    if (!client) {
      throw new InternalServerErrorException(`MCP ${mcpId} is not connected`);
    }

    const result = await client.callTool(
      {
        name: sourceName,
        arguments: args,
      },
      undefined,
      { signal: abortSignal },
    );

    this.logger.info({ mcpId, sourceName }, 'MCP tool call completed');

    return result.content;
  }

  onApplicationShutdown(): void {
    for (const id of Array.from(this.clients.keys())) {
      void this.disconnect(id as UUID);
    }
  }

  private async performConnect(mcp: McpEntity): Promise<McpDiscoveredTool[]> {
    if (this.clients.has(mcp.id)) {
      await this.disconnect(mcp.id);
    }

    const transport = await this.createTransport(mcp);
    if (!transport) {
      throw new InternalServerErrorException(`Invalid configuration for MCP ${mcp.name}`);
    }

    const { Client } = await loadMcpRuntime();
    const client = new Client({ version: '1.0.0', name: mcp.name });

    try {
      await this.connectClientWithTimeout(client, transport);
      const tools = await this.listTools(client);

      this.clients.set(mcp.id, client);
      this.logger.info({ mcpId: mcp.id, count: tools.length }, 'MCP connected');

      return tools;
    } catch (err) {
      this.logger.error({ mcpId: mcp.id, error: err instanceof Error ? err.message : String(err) }, 'Failed to connect MCP');
      await client.close().catch(() => {});
      throw err;
    }
  }

  private async connectClientWithTimeout(client: McpClient, transport: McpClientTransport): Promise<void> {
    let timeout: NodeJS.Timeout | undefined;

    try {
      await Promise.race([
        client.connect(transport),
        new Promise<never>((_, reject) => {
          timeout = setTimeout(() => reject(new InternalServerErrorException('MCP connection timeout')), MCP_CONNECTION_TIMEOUT_MS);
        }),
      ]);
    } finally {
      if (timeout) {
        clearTimeout(timeout);
      }
    }
  }

  private async listTools(client: McpClient): Promise<McpDiscoveredTool[]> {
    const toolsResult = await client.listTools();
    const tools = toolsResult.tools ?? [];

    return tools.map((tool) => ({
      sourceName: tool.name,
      description: tool.description || `Tool ${tool.name}`,
      parametersSchema: tool.inputSchema || { type: 'object', properties: {} },
    }));
  }

  private async createTransport(mcp: McpEntity): Promise<McpClientTransport | null> {
    const { StdioClientTransport, StreamableHTTPClientTransport } = await loadMcpRuntime();
    const config = (await this.securityPolicy.validateConfigWithResolvedHost({ ...mcp, envData: await this.pluginSecrets.resolve(mcp) })) as Pick<
      McpEntity,
      'transport' | 'command' | 'args' | 'url' | 'envData'
    >;

    if (config.transport === McpTransport.STDIO && config.command) {
      const args = config.args || [];
      const env = this.securityPolicy.buildStdioEnvironment(config.envData);
      return new StdioClientTransport({ command: config.command, args, env });
    }

    if (isRemoteMcpTransport(config.transport) && config.url) {
      return new StreamableHTTPClientTransport(new URL(config.url));
    }

    this.logger.error({ mcpId: mcp.id }, 'Invalid MCP transport configuration');
    return null;
  }
}
