import { randomUUID } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { join } from 'node:path';

export type AcpOrchestrationIntent =
  | { toolName: 'send_task'; input: { instruction: string; targetStepId?: string | null; label?: string | null } }
  | { toolName: 'complete_subagency'; input: { output: string; targetStepId?: string | null } }
  | {
      toolName: 'post_task_comment';
      input: {
        type: 'handoff' | 'finding' | 'decision' | 'risk' | 'question' | 'validation' | 'summary';
        body: string;
        evidence?: Array<{ kind: 'message' | 'trace_event' | 'tool_event' | 'file' | 'revision' | 'comment'; ref: string; label?: string }>;
      };
    }
  | {
      toolName: 'list_task_comments';
      input: {
        types?: Array<'handoff' | 'finding' | 'decision' | 'risk' | 'question' | 'validation' | 'summary'>;
        stepId?: string;
        attempt?: number;
        cursor?: string;
        limit?: number;
      };
    }
  | {
      toolName: 'finish_task_with_status';
      input: {
        status: 'completed' | 'failed' | 'cancelled';
        summary: string;
        validation?: string;
        revisionId?: string;
        failureCode?: string;
        failureMessage?: string;
        evidence?: Array<{ kind: 'message' | 'trace_event' | 'tool_event' | 'file' | 'revision' | 'comment'; ref: string; label?: string }>;
      };
    };

type RecordedAcpOrchestrationIntent = AcpOrchestrationIntent & { result: unknown };

export type AcpOrchestrationSession = {
  collaborationProtocolVersion?: number;
  canExitSubagency: boolean;
  terminalStep: boolean;
  postTaskComment(input: Extract<AcpOrchestrationIntent, { toolName: 'post_task_comment' }>['input']): Promise<unknown>;
  listTaskComments(input: Extract<AcpOrchestrationIntent, { toolName: 'list_task_comments' }>['input']): Promise<unknown>;
  commitTerminalOutcome(input: Extract<AcpOrchestrationIntent, { toolName: 'finish_task_with_status' }>['input']): Promise<unknown>;
};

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
  private readonly intents: RecordedAcpOrchestrationIntent[] = [];
  private server: Server | null = null;

  constructor(private readonly session: AcpOrchestrationSession) {}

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
        { name: 'LILKA_ORCHESTRATION_CAN_EXIT_SUBAGENCY', value: String(this.session.canExitSubagency) },
        { name: 'LILKA_ORCHESTRATION_TERMINAL_STEP', value: String(this.session.terminalStep) },
      ],
    };
  }

  drain(): RecordedAcpOrchestrationIntent[] {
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
      const recorded = await this.parseIntent(JSON.parse(raw));
      this.intents.push(recorded);
      this.respond(response, 200, { accepted: true, result: recorded.result });
    } catch (error) {
      this.respond(response, 400, { error: error instanceof Error ? error.message : String(error) });
    }
  }

  private async parseIntent(value: unknown): Promise<RecordedAcpOrchestrationIntent> {
    if (!value || typeof value !== 'object') throw new Error('Invalid orchestration intent');
    const intent = value as { toolName?: unknown; input?: Record<string, unknown> };
    if (!intent.input || typeof intent.input !== 'object') throw new Error('Orchestration intent input is required');
    const targetStepId = typeof intent.input.targetStepId === 'string' ? intent.input.targetStepId : null;
    const label = typeof intent.input.label === 'string' ? intent.input.label : null;
    if (intent.toolName === 'send_task' && typeof intent.input.instruction === 'string' && intent.input.instruction.trim()) {
      return { toolName: 'send_task', input: { instruction: intent.input.instruction, targetStepId, label }, result: { success: true } };
    }
    if (intent.toolName === 'complete_subagency' && this.session.canExitSubagency && typeof intent.input.output === 'string' && intent.input.output.trim()) {
      if ((this.session.collaborationProtocolVersion ?? 1) >= 3 && targetStepId) {
        throw new Error('SUBAGENCY_TARGET_FORBIDDEN: the parent workflow owns the continuation.');
      }
      return { toolName: 'complete_subagency', input: { output: intent.input.output, targetStepId }, result: { success: true } };
    }
    if (intent.toolName === 'post_task_comment') {
      const type = this.commentType(intent.input.type);
      const body = this.requiredString(intent.input.body, 'Comment body');
      const input = { type, body, evidence: this.evidence(intent.input.evidence) };
      return { toolName: 'post_task_comment', input, result: await this.session.postTaskComment(input) };
    }
    if (intent.toolName === 'list_task_comments') {
      const input = {
        ...(Array.isArray(intent.input.types) ? { types: intent.input.types.map((value) => this.commentType(value)) } : {}),
        ...(typeof intent.input.stepId === 'string' ? { stepId: intent.input.stepId } : {}),
        ...(typeof intent.input.attempt === 'number' ? { attempt: intent.input.attempt } : {}),
        ...(typeof intent.input.cursor === 'string' ? { cursor: intent.input.cursor } : {}),
        ...(typeof intent.input.limit === 'number' ? { limit: intent.input.limit } : {}),
      };
      return { toolName: 'list_task_comments', input, result: await this.session.listTaskComments(input) };
    }
    if (intent.toolName === 'finish_task_with_status') {
      if (!this.session.terminalStep) throw new Error('TASK_STEP_NOT_TERMINAL: call send_task with an allowed nonterminal destination.');
      const status = intent.input.status;
      if (status !== 'completed' && status !== 'failed' && status !== 'cancelled') throw new Error('Invalid terminal task status');
      const input: Extract<AcpOrchestrationIntent, { toolName: 'finish_task_with_status' }>['input'] = {
        status,
        summary: this.requiredString(intent.input.summary, 'Terminal summary'),
        ...(typeof intent.input.validation === 'string' ? { validation: intent.input.validation } : {}),
        ...(typeof intent.input.revisionId === 'string' ? { revisionId: intent.input.revisionId } : {}),
        ...(typeof intent.input.failureCode === 'string' ? { failureCode: intent.input.failureCode } : {}),
        ...(typeof intent.input.failureMessage === 'string' ? { failureMessage: intent.input.failureMessage } : {}),
        evidence: this.evidence(intent.input.evidence),
      };
      return { toolName: 'finish_task_with_status', input, result: { success: true, ...((await this.session.commitTerminalOutcome(input)) as object) } };
    }
    throw new Error(`Unsupported orchestration tool "${String(intent.toolName ?? '')}"`);
  }

  private requiredString(value: unknown, label: string): string {
    if (typeof value !== 'string' || !value.trim()) throw new Error(`${label} is required`);
    return value;
  }

  private commentType(value: unknown): Extract<AcpOrchestrationIntent, { toolName: 'post_task_comment' }>['input']['type'] {
    if (
      value === 'handoff' ||
      value === 'finding' ||
      value === 'decision' ||
      value === 'risk' ||
      value === 'question' ||
      value === 'validation' ||
      value === 'summary'
    ) {
      return value;
    }
    throw new Error('Invalid task comment type');
  }

  private evidence(value: unknown): Array<{ kind: 'message' | 'trace_event' | 'tool_event' | 'file' | 'revision' | 'comment'; ref: string; label?: string }> {
    if (!Array.isArray(value)) return [];
    return value.flatMap((item) => {
      if (!item || typeof item !== 'object') return [];
      const record = item as Record<string, unknown>;
      if (
        (record.kind !== 'message' &&
          record.kind !== 'trace_event' &&
          record.kind !== 'tool_event' &&
          record.kind !== 'file' &&
          record.kind !== 'revision' &&
          record.kind !== 'comment') ||
        typeof record.ref !== 'string'
      ) {
        return [];
      }
      return [{ kind: record.kind, ref: record.ref, ...(typeof record.label === 'string' ? { label: record.label } : {}) }];
    });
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
