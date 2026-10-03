import { randomUUID } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { ActionSurfaceConfig, ActionSurfaceTraceEvent } from '@/server/shared/types/action-surface';
import { buildSendTaskRouteCatalog, validateSendTaskRoute } from '../../domain/services/send-task-route-validation';
import { resolveAcpMcpScript } from './acp-mcp-script-path';
import type { AcpOrchestrationIntent, AcpOrchestrationSession } from './acp-orchestration.types';

export type { AcpOrchestrationIntent, AcpOrchestrationSession } from './acp-orchestration.types';

type RecordedAcpOrchestrationIntent = AcpOrchestrationIntent & { result: unknown };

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

  constructor(
    private readonly session: AcpOrchestrationSession,
    private readonly hooks?: {
      onExecuteStart?: () => void;
      onExecuteEnd?: () => void;
      onTrace?: (event: ActionSurfaceTraceEvent) => void | Promise<void>;
      config?: Partial<ActionSurfaceConfig> | null;
    },
  ) {}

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
      args: [resolveAcpMcpScript('acp-orchestration-mcp')],
      env: [
        { name: 'LILKA_ORCHESTRATION_URL', value: `http://127.0.0.1:${address.port}` },
        { name: 'LILKA_ORCHESTRATION_TOKEN', value: this.token },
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
    if (request.headers.authorization !== `Bearer ${this.token}`) {
      this.respond(response, 401, { error: 'Unauthorized' });
      return;
    }
    try {
      if (request.method === 'GET' && request.url === '/tools') {
        this.respond(response, 200, {
          tools: [
            {
              name: 'send_task',
              description: 'Hand off work to an authorized route.',
              inputSchema: {
                type: 'object',
                properties: {
                  instruction: { type: 'string' },
                  targetStepId: {
                    type: 'string',
                    enum: [...(this.session.allowedNextStepIds ?? []), this.session.finalStepId, this.session.failStepId].filter(Boolean),
                  },
                  label: { type: 'string' },
                },
                required: ['instruction', 'targetStepId'],
                additionalProperties: false,
              },
            },
            {
              name: 'post_task_comment',
              description: 'Post a comment on the current task.',
              inputSchema: {
                type: 'object',
                properties: { body: { type: 'string' }, evidence: { type: 'array', items: { type: 'object' } } },
                required: ['body'],
                additionalProperties: false,
              },
            },
            {
              name: 'list_task_comments',
              description: 'Read comments on the current task.',
              inputSchema: {
                type: 'object',
                properties: { stepId: { type: 'string' }, attempt: { type: 'number' }, cursor: { type: 'string' }, limit: { type: 'number' } },
                additionalProperties: false,
              },
            },
          ],
        });
        return;
      }
      if (request.method !== 'POST' || request.url !== '/intent') {
        this.respond(response, 404, { error: 'Not found' });
        return;
      }
      const parsed = JSON.parse(await this.readBody(request)) as { name?: unknown; arguments?: unknown };
      if (typeof parsed.name !== 'string' || !parsed.arguments || typeof parsed.arguments !== 'object' || Array.isArray(parsed.arguments))
        throw new Error('ACTION_CHOICE_REQUIRED');
      this.hooks?.onExecuteStart?.();
      let result: unknown;
      try {
        const recorded = await this.parseIntent({ toolName: parsed.name, input: parsed.arguments });
        this.intents.push(recorded);
        result = recorded.result;
      } finally {
        this.hooks?.onExecuteEnd?.();
      }
      this.respond(response, 200, { accepted: true, result });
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
      const completionMode = this.session.completionMode ?? (this.session.terminalStep ? 'task_terminal' : 'handoff');
      const catalog =
        this.session.stepCatalog ??
        buildSendTaskRouteCatalog({
          finalStepId: this.session.finalStepId,
          failStepId: this.session.failStepId,
        });
      const validation = validateSendTaskRoute({
        completionMode,
        finalStepId: this.session.finalStepId,
        failStepId: this.session.failStepId,
        allowedNextStepIds: this.session.allowedNextStepIds,
        targetStepId: targetStepId ?? '',
        label,
        catalog,
      });
      if (!validation.success) {
        return {
          toolName: 'send_task',
          input: { instruction: intent.input.instruction, targetStepId, label },
          result: {
            success: false,
            code: validation.code,
            error: validation.error,
            nextStep: validation.nextStep,
          },
        };
      }
      return {
        toolName: 'send_task',
        input: { instruction: intent.input.instruction, targetStepId: validation.resolvedStepId, label },
        result: { success: true, targetStepId: validation.resolvedStepId, label: label ?? null },
      };
    }
    if (intent.toolName === 'post_task_comment') {
      const body = this.requiredString(intent.input.body, 'Comment body');
      const input = { body, evidence: this.evidence(intent.input.evidence) };
      return { toolName: 'post_task_comment', input, result: await this.session.postTaskComment(input) };
    }
    if (intent.toolName === 'list_task_comments') {
      const input = {
        ...(typeof intent.input.stepId === 'string' ? { stepId: intent.input.stepId } : {}),
        ...(typeof intent.input.attempt === 'number' ? { attempt: intent.input.attempt } : {}),
        ...(typeof intent.input.cursor === 'string' ? { cursor: intent.input.cursor } : {}),
        ...(typeof intent.input.limit === 'number' ? { limit: intent.input.limit } : {}),
      };
      return { toolName: 'list_task_comments', input, result: await this.session.listTaskComments(input) };
    }
    throw new Error(`Unsupported orchestration tool "${String(intent.toolName ?? '')}"`);
  }

  private requiredString(value: unknown, label: string): string {
    if (typeof value !== 'string' || !value.trim()) throw new Error(`${label} is required`);
    return value;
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
