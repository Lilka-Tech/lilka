import { randomUUID } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { join } from 'node:path';
import type { WorkspaceToolDispatcher } from '@/server/lilka/tools/domain/services/workspace-tool-dispatcher.service';
import { yieldToEventLoop } from '@/server/shared/helpers/yield-event-loop.helper';
import type { AcpClientCapabilities } from './acp-types';

export type AcpWorkspaceMcpConfig = {
  type: 'stdio';
  name: 'lilka-workspace';
  command: string;
  args: string[];
  env: Array<{ name: string; value: string }>;
};

type WorkspaceToolSchema = {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
};

/**
 * Groups whose tools are already covered by native ACP protocol capabilities
 * and should be excluded from the workspace MCP to avoid duplication.
 */
const FS_COVERED_GROUPS = new Set(['filesystem']);
const TERMINAL_COVERED_GROUPS = new Set(['git']);
const TERMINAL_COVERED_TOOL_NAMES = new Set(['run_shell']);

/**
 * Per-ACP-session bridge that exposes Lilka workspace tools as an MCP server.
 * The external ACP only sees a standard MCP server (`lilka-workspace`);
 * tool execution is handled server-side by `WorkspaceToolDispatcher`.
 *
 * Tools that duplicate native ACP capabilities (fs/*, terminal/*) are filtered
 * based on the resolved `AcpClientCapabilities` for the session.
 */
export class AcpWorkspaceBridge {
  private readonly token = randomUUID();
  private server: Server | null = null;
  private readonly filteredTools: WorkspaceToolSchema[];

  constructor(
    private readonly permittedToolNames: string[],
    private readonly dispatcher: WorkspaceToolDispatcher,
    private readonly capabilities: AcpClientCapabilities,
    private readonly useRtk = false,
    private readonly onToolExecute?: (toolName: string, args: Record<string, unknown>) => void,
  ) {
    this.filteredTools = this.resolveFilteredTools();
  }

  /** Returns the number of tools that will be exposed (after filtering). */
  get toolCount(): number {
    return this.filteredTools.length;
  }

  async open(): Promise<AcpWorkspaceMcpConfig> {
    if (this.server) throw new Error('ACP workspace bridge is already open');
    this.server = createServer((request, response) => void this.handleRequest(request, response));
    await new Promise<void>((resolve, reject) => {
      this.server?.once('error', reject);
      this.server?.listen(0, '127.0.0.1', () => resolve());
    });
    const address = this.server.address();
    if (!address || typeof address === 'string') throw new Error('ACP workspace bridge did not expose a TCP address');

    return {
      type: 'stdio',
      name: 'lilka-workspace',
      command: process.execPath,
      args: [join(__dirname, 'acp-workspace-mcp.ts')],
      env: [
        { name: 'LILKA_WORKSPACE_URL', value: `http://127.0.0.1:${address.port}` },
        { name: 'LILKA_WORKSPACE_TOKEN', value: this.token },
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
    if (request.headers.authorization !== `Bearer ${this.token}`) {
      this.respond(response, 401, { error: 'Unauthorized' });
      return;
    }

    if (request.method === 'GET' && request.url === '/tools') {
      this.respond(response, 200, { tools: this.filteredTools });
      return;
    }

    if (request.method === 'POST' && request.url === '/execute') {
      await this.handleExecute(request, response);
      return;
    }

    this.respond(response, 404, { error: 'Not found' });
  }

  private async handleExecute(request: IncomingMessage, response: ServerResponse): Promise<void> {
    try {
      const raw = await this.readBody(request);
      const parsed = JSON.parse(raw) as { name?: string; arguments?: Record<string, unknown> };
      const toolName = parsed.name;
      const args = parsed.arguments ?? {};

      if (typeof toolName !== 'string' || !toolName.trim()) {
        this.respond(response, 400, { error: 'Tool name is required' });
        return;
      }

      if (!this.filteredTools.some((t) => t.name === toolName)) {
        this.respond(response, 403, { error: `Tool "${toolName}" is not permitted for this ACP session` });
        return;
      }

      if (toolName === 'run_shell' && this.useRtk) args.useRtk = true;
      await yieldToEventLoop();
      this.onToolExecute?.(toolName, args);
      const result = await this.dispatcher.execute(toolName, args);
      this.respond(response, 200, { result });
    } catch (error) {
      this.respond(response, 500, { error: error instanceof Error ? error.message : String(error) });
    }
  }

  private resolveFilteredTools(): WorkspaceToolSchema[] {
    const schemas: WorkspaceToolSchema[] = [];

    for (const name of this.permittedToolNames) {
      const definition = this.dispatcher.getSchema(name);
      if (!definition) continue;
      if (this.isDuplicateOfNativeCapability(definition)) continue;

      schemas.push({
        name: definition.name,
        description: definition.description,
        inputSchema: definition.parametersSchema,
      });
    }

    return schemas;
  }

  private isDuplicateOfNativeCapability(definition: { group: string; name: string }): boolean {
    const group = definition.group;

    if (this.capabilities.fs && FS_COVERED_GROUPS.has(group)) return true;
    if (this.capabilities.terminal && TERMINAL_COVERED_GROUPS.has(group)) return true;
    if (this.capabilities.terminal && TERMINAL_COVERED_TOOL_NAMES.has(definition.name)) return true;

    return false;
  }

  private readBody(request: IncomingMessage): Promise<string> {
    const maxBodySize = 1024 * 1024; // 1MB
    return new Promise((resolve, reject) => {
      let body = '';
      let byteLength = 0;
      request.setEncoding('utf8');
      request.on('data', (chunk: string) => {
        byteLength += Buffer.byteLength(chunk);
        if (byteLength > maxBodySize) {
          request.destroy();
          reject(new Error('Request body too large'));
          return;
        }
        body += chunk;
      });
      request.on('end', () => resolve(body));
      request.on('error', reject);
    });
  }

  private respond(response: ServerResponse, status: number, body: unknown): void {
    response.writeHead(status, { 'Content-Type': 'application/json' });
    response.end(JSON.stringify(body));
  }
}
