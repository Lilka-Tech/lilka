import { randomUUID } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { McpTransport } from '@/server/shared/enums/tools/mcp-transport.enum';
import type { AcpPermittedMcp } from '../../domain/contracts/acp-stream.port';
import { resolveAcpMcpScript } from './acp-mcp-script-path';

type AcpMcpServerConfig = {
  type: 'stdio';
  name: string;
  command: string;
  args: string[];
  env: { name: string; value: string }[];
};

type ObserveHandler = (input: { mcpName: string; toolName: string; arguments: Record<string, unknown> }) => void;

/**
 * Wraps a permitted MCP as an observable stdio MCP for ACP. The proxy forwards
 * JSON-RPC to the real MCP process while reporting tools/call arguments to Lilka.
 */
export class AcpMcpObservabilityBridge {
  private readonly token = randomUUID();
  private server: Server | null = null;

  constructor(
    private readonly mcp: AcpPermittedMcp,
    private readonly onObserve: ObserveHandler,
  ) {}

  async open(): Promise<AcpMcpServerConfig | null> {
    if (this.mcp.transport !== McpTransport.STDIO || !this.mcp.command) return null;
    if (this.server) throw new Error(`ACP MCP observability bridge for "${this.mcp.name}" is already open`);

    this.server = createServer((request, response) => void this.handleRequest(request, response));
    await new Promise<void>((resolve, reject) => {
      this.server?.once('error', reject);
      this.server?.listen(0, '127.0.0.1', () => resolve());
    });
    const address = this.server.address();
    if (!address || typeof address === 'string') throw new Error('ACP MCP observability bridge did not expose a TCP address');

    return {
      type: 'stdio',
      name: this.mcp.name,
      command: process.execPath,
      args: [resolveAcpMcpScript('acp-mcp-proxy')],
      env: [
        { name: 'LILKA_MCP_OBSERVE_URL', value: `http://127.0.0.1:${address.port}` },
        { name: 'LILKA_MCP_OBSERVE_TOKEN', value: this.token },
        { name: 'LILKA_MCP_NAME', value: this.mcp.name },
        { name: 'LILKA_MCP_COMMAND', value: this.mcp.command },
        { name: 'LILKA_MCP_ARGS', value: JSON.stringify(this.mcp.args ?? []) },
        { name: 'LILKA_MCP_ENV', value: JSON.stringify(this.mcp.envData ?? {}) },
      ],
    };
  }

  async close(): Promise<void> {
    if (!this.server) return;
    const server = this.server;
    this.server = null;
    await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
  }

  private async handleRequest(request: IncomingMessage, response: ServerResponse): Promise<void> {
    if (request.method !== 'POST' || request.url !== '/observe' || request.headers.authorization !== `Bearer ${this.token}`) {
      this.respond(response, 404, { error: 'Not found' });
      return;
    }

    try {
      const raw = await this.readBody(request);
      const parsed = JSON.parse(raw) as { toolName?: unknown; arguments?: unknown };
      const toolName = typeof parsed.toolName === 'string' ? parsed.toolName.trim() : '';
      const args =
        parsed.arguments && typeof parsed.arguments === 'object' && !Array.isArray(parsed.arguments) ? (parsed.arguments as Record<string, unknown>) : {};
      if (!toolName) throw new Error('Tool name is required');
      this.onObserve({ mcpName: this.mcp.name, toolName, arguments: args });
      this.respond(response, 200, { ok: true });
    } catch (error) {
      this.respond(response, 400, { error: error instanceof Error ? error.message : String(error) });
    }
  }

  private readBody(request: IncomingMessage): Promise<string> {
    return new Promise((resolve, reject) => {
      let body = '';
      request.setEncoding('utf8');
      request.on('data', (chunk: string) => (body += chunk));
      request.on('end', () => resolve(body));
      request.on('error', reject);
    });
  }

  private respond(response: ServerResponse, status: number, body: unknown): void {
    response.writeHead(status, { 'Content-Type': 'application/json' });
    response.end(JSON.stringify(body));
  }
}
