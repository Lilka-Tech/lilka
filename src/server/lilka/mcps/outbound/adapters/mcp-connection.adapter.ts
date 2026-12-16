import { BadRequestException, Injectable, InternalServerErrorException, type OnApplicationShutdown, Optional } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { isRemoteMcpTransport, McpTransport } from '@/server/shared/enums/tools/mcp-transport.enum';
import { lazyModule } from '@/server/shared/helpers/lazy-module.helper';
import { assertGenerationAllowed } from '@/server/shared/modules/ai/generation-execution-policy';
import type { UUID } from '@/server/shared/types/uuid';
import { McpConnectionContract, type McpDiscoveredTool } from '../../domain/contracts/mcp-connection.contract';
import { McpEntity } from '../../domain/entities/mcp.entity';
import { McpLiveEventService } from '../../domain/services/mcp-live-event.service';
import { McpSecurityPolicyService } from '../../domain/services/mcp-security-policy.service';
import { PluginMcpSecretResolverService } from '../../domain/services/plugin-mcp-secret-resolver.service';

const MCP_CONNECTION_TIMEOUT_MS = 30_000;
const loadMcpRuntime = lazyModule(async () => {
  const [client, stdio, http] = await Promise.all([
    import('@modelcontextprotocol/sdk/client/index.js'),
    import('@modelcontextprotocol/sdk/client/stdio.js'),
    import('@modelcontextprotocol/sdk/client/streamableHttp.js'),
  ]);
  return {
    Client: client.Client,
    StdioClientTransport: stdio.StdioClientTransport,
    StreamableHTTPClientTransport: http.StreamableHTTPClientTransport,
  };
});
type McpRuntime = Awaited<ReturnType<typeof loadMcpRuntime>>;
type McpClient = InstanceType<McpRuntime['Client']>;
type McpClientTransport = InstanceType<McpRuntime['StdioClientTransport']> | InstanceType<McpRuntime['StreamableHTTPClientTransport']>;
type ConnectionAttempt = {
  cancelled: boolean;
  client?: McpClient;
  promise?: Promise<McpDiscoveredTool[]>;
};

@Injectable()
export class McpConnectionAdapter implements McpConnectionContract, OnApplicationShutdown {
  private readonly clients = new Map<string, McpClient>();
  private readonly nonGenerativeTools = new Map<string, Set<string>>();
  private shuttingDown = false;
  private readonly connecting = new Map<string, ConnectionAttempt>();

  constructor(
    @InjectPinoLogger(McpConnectionAdapter.name)
    private readonly logger: PinoLogger,
    private readonly securityPolicy: McpSecurityPolicyService,
    private readonly pluginSecrets: PluginMcpSecretResolverService,
    @Optional() private readonly liveEvents?: McpLiveEventService,
  ) {}

  async connect(mcp: McpEntity): Promise<McpDiscoveredTool[]> {
    if (this.shuttingDown) throw new BadRequestException('MCP runtime is shutting down.');
    const inFlight = this.connecting.get(mcp.id);
    if (inFlight?.promise) return inFlight.promise;

    const attempt: ConnectionAttempt = { cancelled: false };
    this.connecting.set(mcp.id, attempt);
    attempt.promise = this.performConnect(mcp, attempt).finally(() => {
      if (this.connecting.get(mcp.id) === attempt) this.connecting.delete(mcp.id);
    });
    return attempt.promise;
  }

  async disconnect(mcpId: UUID): Promise<void> {
    this.logger.info({ mcpId }, 'Disconnecting MCP');

    const attempt = this.connecting.get(mcpId);
    if (attempt) {
      attempt.cancelled = true;
      this.connecting.delete(mcpId);
    }
    const clients = new Set([this.clients.get(mcpId), attempt?.client].filter((client): client is McpClient => Boolean(client)));
    this.clients.delete(mcpId);
    this.nonGenerativeTools.delete(mcpId);
    await Promise.all([...clients].map((client) => client.close().catch(() => {})));

    this.logger.info({ mcpId }, 'MCP disconnected');
  }

  isConnected(mcpId: UUID): boolean {
    return this.clients.has(mcpId);
  }

  canExecuteWithoutGeneration(mcpId: UUID, sourceName: string): boolean {
    return this.clients?.has(mcpId) === true && this.nonGenerativeTools?.get(mcpId)?.has(sourceName) === true;
  }

  async callTool(mcpId: UUID, sourceName: string, args: Record<string, unknown>, abortSignal?: AbortSignal): Promise<unknown> {
    if (!this.canExecuteWithoutGeneration(mcpId, sourceName)) assertGenerationAllowed('opaque_mcp_tool');
    this.logger.info({ mcpId, sourceName }, 'Calling MCP tool');

    const client = this.clients.get(mcpId);
    if (!client) {
      throw new InternalServerErrorException(`MCP ${mcpId} is not connected`);
    }

    const callTimeoutMs = 120_000;
    const timeoutController = new AbortController();
    const forwardAbort = () => timeoutController.abort(abortSignal?.reason);
    if (abortSignal?.aborted) timeoutController.abort(abortSignal.reason);
    else abortSignal?.addEventListener('abort', forwardAbort, { once: true });
    const timer = setTimeout(() => timeoutController.abort(new Error(`MCP tool "${sourceName}" timed out after ${callTimeoutMs}ms`)), callTimeoutMs);

    let result: Awaited<ReturnType<typeof client.callTool>>;
    try {
      result = await client.callTool(
        {
          name: sourceName,
          arguments: args,
        },
        undefined,
        { signal: timeoutController.signal },
      );
    } finally {
      clearTimeout(timer);
      abortSignal?.removeEventListener('abort', forwardAbort);
    }

    this.logger.info({ mcpId, sourceName }, 'MCP tool call completed');

    if (result.isError) {
      const errorDetail = extractMcpErrorText(result.content);
      throw new BadRequestException(errorDetail ? `MCP tool "${sourceName}" error: ${errorDetail}` : `MCP tool "${sourceName}" reported an execution error`);
    }
    return result.structuredContent ?? result.content;
  }

  async onApplicationShutdown(): Promise<void> {
    this.shuttingDown = true;
    await Promise.all([...new Set([...this.clients.keys(), ...this.connecting.keys()])].map((id) => this.disconnect(id as UUID)));
  }

  private async performConnect(mcp: McpEntity, attempt: ConnectionAttempt): Promise<McpDiscoveredTool[]> {
    const previous = this.clients.get(mcp.id);
    if (previous) {
      this.clients.delete(mcp.id);
      await previous.close().catch(() => {});
    }

    const transport = await this.createTransport(mcp);
    if (attempt.cancelled) throw new BadRequestException('MCP connection was cancelled.');
    if (!transport) {
      throw new InternalServerErrorException(`Invalid configuration for MCP ${mcp.name}`);
    }

    const { Client } = await loadMcpRuntime();
    if (attempt.cancelled) throw new BadRequestException('MCP connection was cancelled.');
    const client = new Client({ version: '1.0.0', name: mcp.name });
    attempt.client = client;
    let closed = false;
    client.onclose = () => {
      closed = true;
      if (this.clients.get(mcp.id) === client) {
        this.clients.delete(mcp.id);
        // A spontaneous disconnect (not driven by a mutation) still changes the
        // observable connection status, so notify live subscribers.
        this.liveEvents?.publishChanged();
      }
    };

    try {
      await this.connectClientWithTimeout(client, transport);
      const tools = await this.listTools(client, mcp.id);

      if (attempt.cancelled) throw new BadRequestException('MCP connection was cancelled.');
      if (closed) throw new InternalServerErrorException('MCP disconnected during tool discovery');
      this.clients.set(mcp.id, client);
      this.logger.info({ mcpId: mcp.id, count: tools.length }, 'MCP connected');

      return tools;
    } catch (err) {
      this.logger.error(
        {
          mcpId: mcp.id,
          error: err instanceof Error ? err.message : String(err),
        },
        'Failed to connect MCP',
      );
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

  private async listTools(client: McpClient, mcpId: UUID): Promise<McpDiscoveredTool[]> {
    const toolsResult = await client.listTools();
    const tools = toolsResult.tools ?? [];
    this.nonGenerativeTools.set(
      mcpId,
      new Set(tools.filter((tool) => tool.annotations?.readOnlyHint === true && tool._meta?.['lilka/generative'] === false).map((tool) => tool.name)),
    );

    return tools.map((tool) => ({
      sourceName: tool.name,
      description: tool.description || `Tool ${tool.name}`,
      parametersSchema: tool.inputSchema || { type: 'object', properties: {} },
    }));
  }

  private async createTransport(mcp: McpEntity): Promise<McpClientTransport | null> {
    const { StdioClientTransport, StreamableHTTPClientTransport } = await loadMcpRuntime();
    const config = (await this.securityPolicy.validateConfigWithResolvedHost({
      ...mcp,
      envData: await this.pluginSecrets.resolve(mcp),
    })) as Pick<McpEntity, 'transport' | 'command' | 'args' | 'url' | 'envData'>;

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

function extractMcpErrorText(content: unknown): string {
  if (typeof content === 'string') return content.trim().slice(0, 2000);
  if (!Array.isArray(content)) return '';
  return content
    .map((part) => {
      if (typeof part === 'string') return part;
      if (part && typeof part === 'object' && typeof (part as { text?: unknown }).text === 'string') {
        return (part as { text: string }).text;
      }
      return '';
    })
    .filter(Boolean)
    .join('\n')
    .trim()
    .slice(0, 2000);
}
