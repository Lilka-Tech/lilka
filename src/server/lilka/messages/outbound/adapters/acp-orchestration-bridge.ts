import { randomUUID } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { join } from 'node:path';

export type AcpOrchestrationIntent =
  | { toolName: 'send_task'; input: { instruction: string; targetStepId?: string | null; label?: string | null } }
  | { toolName: 'complete_subagency'; input: { output: string; targetStepId?: string | null } };

export type AcpOrchestrationMcpConfig = {
  type: 'stdio';
  name: 'lilka-orchestration';
  command: string;
  args: string[];
  env: Array<{ name: string; value: string }>;
};

/**
 * Per-ACP-session bridge for agency control intents. The external ACP only sees
 * a standard MCP server; the capability token and the ephemeral loopback
 * endpoint never grant it authority to select or execute a route.
 */
export class AcpOrchestrationBridge {
  private readonly token = randomUUID();
  private readonly intents: AcpOrchestrationIntent[] = [];
  private server: Server | null = null;

  constructor(private readonly canExitSubagency: boolean) {}

  async open(): Promise<AcpOrchestrationMcpConfig> {
    if (this.server) throw new Error('ACP orchestration bridge is already open');
    this.server = createServer((request, response) => void this.handleRequest(request, response));
    await new Promise<void>((resolve, reject) => {
      this.server?.once('error', reject);
      this.server?.listen(0, '127.0.0.1', () => resolve());
    });
    const address = this.server.address();
    if (!address || typeof address === 'string') throw new Error('ACP orchestration bridge did not expose a TCP address');

    return {
      type: 'stdio',
      name: 'lilka-orchestration',
      command: process.execPath,
      args: [join(__dirname, 'acp-orchestration-mcp.ts')],
      env: [
        { name: 'LILKA_ORCHESTRATION_URL', value: `http://127.0.0.1:${address.port}` },
        { name: 'LILKA_ORCHESTRATION_TOKEN', value: this.token },
        { name: 'LILKA_ORCHESTRATION_CAN_EXIT_SUBAGENCY', value: String(this.canExitSubagency) },
      ],
    };
  }

  drain(): AcpOrchestrationIntent[] {
    const drained = [...this.intents];
    this.intents.length = 0;
    return drained;
  }

  async close(): Promise<void> {
    if (!this.server) return;
    const server = this.server;
    this.server = null;
    await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
  }

  private async handleRequest(request: IncomingMessage, response: ServerResponse): Promise<void> {
    if (request.method !== 'POST' || request.url !== '/intent' || request.headers.authorization !== `Bearer ${this.token}`) {
      this.respond(response, 404, { error: 'Not found' });
      return;
    }
    try {
      const raw = await this.readBody(request);
      const intent = this.parseIntent(JSON.parse(raw));
      this.intents.push(intent);
      this.respond(response, 200, { accepted: true });
    } catch (error) {
      this.respond(response, 400, { error: error instanceof Error ? error.message : String(error) });
    }
  }

  private parseIntent(value: unknown): AcpOrchestrationIntent {
    if (!value || typeof value !== 'object') throw new Error('Invalid orchestration intent');
    const intent = value as { toolName?: unknown; input?: Record<string, unknown> };
    if (!intent.input || typeof intent.input !== 'object') throw new Error('Orchestration intent input is required');
    const targetStepId = typeof intent.input.targetStepId === 'string' ? intent.input.targetStepId : null;
    const label = typeof intent.input.label === 'string' ? intent.input.label : null;
    if (intent.toolName === 'send_task' && typeof intent.input.instruction === 'string' && intent.input.instruction.trim()) {
      return { toolName: 'send_task', input: { instruction: intent.input.instruction, targetStepId, label } };
    }
    if (intent.toolName === 'complete_subagency' && this.canExitSubagency && typeof intent.input.output === 'string' && intent.input.output.trim()) {
      return { toolName: 'complete_subagency', input: { output: intent.input.output, targetStepId } };
    }
    throw new Error(`Unsupported orchestration tool "${String(intent.toolName ?? '')}"`);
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
