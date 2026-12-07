import { Injectable } from '@nestjs/common';
import { EgressPolicyService } from '@/server/apps/coding-agents/cloud/domain/services/egress-policy.service';
import { assertPortableMcpArgs } from '@/server/shared/cloud/safe-harness-tar';
import { isRemoteMcpTransport, McpTransport } from '@/server/shared/enums/tools/mcp-transport.enum';
import { lazyModule } from '@/server/shared/helpers/lazy-module.helper';
import { type CloudHarnessMcpDiscoveredTool, type CloudHarnessMcpDocument, type CloudHarnessMcpRegistrySnapshot } from '../types/cloud-harness-mcp.types';

const MCP_CONNECTION_TIMEOUT_MS = 30_000;
const ALLOWLIST_ENV = 'LILKA_MCP_STDIO_ALLOWLIST';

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
type McpTransportInstance = InstanceType<McpRuntime['StdioClientTransport']> | InstanceType<McpRuntime['StreamableHTTPClientTransport']>;

export type CloudHarnessMcpTransportFactory = (document: CloudHarnessMcpDocument, env: Record<string, string>) => Promise<McpTransportInstance>;

export type CloudHarnessMcpBridgeSession = {
  listTools(mcpRefs?: string[]): CloudHarnessMcpDiscoveredTool[];
  callTool(mcpRef: string, toolName: string, args: Record<string, unknown>, signal?: AbortSignal): Promise<unknown>;
  close(): Promise<void>;
};

export type CloudHarnessMcpBridgeOpenInput = {
  registry: CloudHarnessMcpRegistrySnapshot;
  secrets: Record<string, string>;
  allowedHosts: string[];
  signal?: AbortSignal;
  transportFactory?: CloudHarnessMcpTransportFactory;
};

type ConnectedMcp = {
  document: CloudHarnessMcpDocument;
  client: McpClient;
  tools: CloudHarnessMcpDiscoveredTool[];
};

@Injectable()
export class CloudHarnessMcpBridge {
  constructor(private readonly egress: EgressPolicyService) {}

  async openSession(input: CloudHarnessMcpBridgeOpenInput): Promise<CloudHarnessMcpBridgeSession> {
    const connected = new Map<string, ConnectedMcp>();
    const transportFactory = input.transportFactory ?? ((document, env) => this.createTransport(document, env, input.allowedHosts));
    try {
      for (const document of [...input.registry.mcps.values()].sort((left, right) => left.ref.localeCompare(right.ref))) {
        if (input.signal?.aborted) throw new Error('MCP bridge session aborted');
        const env = this.resolveEnv(document, input.secrets);
        const transport = await transportFactory(document, env);
        const client = await this.connectClient(document, transport, input.signal);
        const tools = await this.discoverTools(document, client);
        connected.set(document.ref, { document, client, tools });
      }
    } catch (error) {
      await this.closeClients(connected);
      throw error;
    }

    return {
      listTools: (mcpRefs) => this.listTools(connected, mcpRefs),
      callTool: (mcpRef, toolName, args, signal) => this.callTool(connected, mcpRef, toolName, args, signal),
      close: () => this.closeClients(connected),
    };
  }

  private listTools(connected: Map<string, ConnectedMcp>, mcpRefs?: string[]): CloudHarnessMcpDiscoveredTool[] {
    const allowed = mcpRefs ? new Set(mcpRefs) : null;
    const tools: CloudHarnessMcpDiscoveredTool[] = [];
    for (const [mcpRef, entry] of connected) {
      if (allowed && !allowed.has(mcpRef)) continue;
      tools.push(...entry.tools);
    }
    return tools.sort((left, right) => left.name.localeCompare(right.name));
  }

  private async callTool(
    connected: Map<string, ConnectedMcp>,
    mcpRef: string,
    toolName: string,
    args: Record<string, unknown>,
    signal?: AbortSignal,
  ): Promise<unknown> {
    const entry = connected.get(mcpRef);
    if (!entry) throw new Error(`MCP is not connected: ${mcpRef}`);
    if (!entry.tools.some((tool) => tool.name === toolName)) throw new Error(`MCP tool is not permitted: ${toolName}`);
    const result = await entry.client.callTool({ name: toolName, arguments: args }, undefined, { signal });
    if (result.isError) throw new Error(`MCP tool reported an execution error: ${toolName}`);
    return result.content;
  }

  private async connectClient(document: CloudHarnessMcpDocument, transport: McpTransportInstance, signal?: AbortSignal): Promise<McpClient> {
    const { Client } = await loadMcpRuntime();
    const client = new Client({ version: '1.0.0', name: document.name });
    let timeout: NodeJS.Timeout | undefined;
    try {
      await Promise.race([
        client.connect(transport),
        new Promise<never>((_, reject) => {
          timeout = setTimeout(() => reject(new Error(`MCP connection timeout: ${document.ref}`)), MCP_CONNECTION_TIMEOUT_MS);
        }),
        ...(signal
          ? [new Promise<never>((_, reject) => signal.addEventListener('abort', () => reject(new Error('MCP connection aborted')), { once: true }))]
          : []),
      ]);
    } finally {
      if (timeout) clearTimeout(timeout);
    }
    return client;
  }

  private async discoverTools(document: CloudHarnessMcpDocument, client: McpClient): Promise<CloudHarnessMcpDiscoveredTool[]> {
    const discovered = await client.listTools();
    const declared = new Map((document.tools ?? []).map((tool) => [tool.name, tool]));
    const discoveredTools = (discovered.tools ?? []).map((tool) => {
      const metadata = declared.get(tool.name);
      return {
        mcpRef: document.ref,
        mcpName: document.name,
        name: tool.name,
        description: tool.description || metadata?.description || `Tool ${tool.name}`,
        parametersSchema: (tool.inputSchema as Record<string, unknown>) ?? metadata?.parametersSchema ?? { type: 'object', properties: {} },
      };
    });
    if (declared.size > 0) {
      const allowed = new Set(declared.keys());
      return discoveredTools.filter((tool) => allowed.has(tool.name)).sort((left, right) => left.name.localeCompare(right.name));
    }
    if (document.tools.length > 0) {
      return document.tools.map((tool) => ({
        mcpRef: document.ref,
        mcpName: document.name,
        name: tool.name,
        description: tool.description,
        parametersSchema: tool.parametersSchema ?? { type: 'object', properties: {} },
      }));
    }
    return [];
  }

  private async createTransport(document: CloudHarnessMcpDocument, env: Record<string, string>, allowedHosts: string[]): Promise<McpTransportInstance> {
    const { StdioClientTransport, StreamableHTTPClientTransport } = await loadMcpRuntime();
    if (document.transport === McpTransport.STDIO) {
      if (!document.command) throw new Error(`MCP stdio transport requires a command: ${document.ref}`);
      const command = this.assertAllowedCommand(document.command);
      const args = assertPortableMcpArgs(document.args);
      return new StdioClientTransport({ command, args, env });
    }
    if (isRemoteMcpTransport(document.transport)) {
      if (!document.url) throw new Error(`MCP remote transport requires a URL: ${document.ref}`);
      const endpoint = await this.egress.assertAllowed(document.url, allowedHosts);
      return new StreamableHTTPClientTransport(endpoint);
    }
    throw new Error(`Unsupported MCP transport: ${document.transport}`);
  }

  private resolveEnv(document: CloudHarnessMcpDocument, secrets: Record<string, string>): Record<string, string> {
    const env: Record<string, string> = {
      PATH: process.env.PATH ?? '/usr/local/bin:/usr/bin:/bin',
      LANG: process.env.LANG ?? 'en_US.UTF-8',
    };
    for (const [envKey, secretName] of Object.entries(document.envBindings ?? {})) {
      const value = secrets[secretName];
      if (!value) throw new Error(`Missing MCP secret binding: ${secretName}`);
      env[envKey] = value;
    }
    return env;
  }

  private assertAllowedCommand(command: string): string {
    const trimmed = command.trim();
    if (!trimmed || trimmed.includes('/') || trimmed.includes('\\')) throw new Error(`MCP stdio command is not portable: ${command}`);
    const allowed = new Set(
      (process.env[ALLOWLIST_ENV] ?? 'node,bun')
        .split(',')
        .map((entry) => entry.trim())
        .filter(Boolean),
    );
    if (!allowed.has(trimmed)) throw new Error(`MCP stdio command is not allowlisted: ${trimmed}`);
    return trimmed;
  }

  private async closeClients(connected: Map<string, ConnectedMcp>): Promise<void> {
    await Promise.all([...connected.values()].map((entry) => entry.client.close().catch(() => undefined)));
    connected.clear();
  }
}
