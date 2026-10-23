import { admissionJournalFor } from '../../domain/services/admission-journal';
import { DataSource } from 'typeorm';
import { InjectDataSource } from '@nestjs/typeorm';
import { InferencePhaseAdmission } from '../../domain/services/execution-admission';
import { approveAll, type CopilotSession, type Tool as CopilotTool, type SessionEvent } from '@github/copilot-sdk';
import { Injectable, Optional } from '@nestjs/common';
import type { ModelMessage, TextStreamPart, ToolSet } from 'ai';
import { asSchema } from 'ai';
import { OAuthConnectionsRepository } from '@/server/lilka/oauth-connections/domain/repositories/oauth-connections.repository';
import { GitHubCopilotRuntimeService } from '@/server/lilka/oauth-connections/domain/services/github-copilot-runtime.service';
import type { InstructionBlock } from '../../domain/services/instruction-context';

type StreamChunk = TextStreamPart<ToolSet>;

class AsyncChunkQueue {
  private readonly values: StreamChunk[] = [];
  private readonly waiters: Array<(value: IteratorResult<StreamChunk>) => void> = [];
  private closed = false;

  push(value: StreamChunk): void {
    const waiter = this.waiters.shift();
    if (waiter) waiter({ value, done: false });
    else this.values.push(value);
  }

  close(): void {
    this.closed = true;
    for (const waiter of this.waiters.splice(0)) waiter({ value: undefined, done: true });
  }

  async next(): Promise<IteratorResult<StreamChunk>> {
    const value = this.values.shift();
    if (value) return { value, done: false };
    if (this.closed) return { value: undefined, done: true };
    return new Promise((resolve) => this.waiters.push(resolve));
  }
}

@Injectable()
export class GitHubCopilotStreamAdapter {
  constructor(
    private readonly runtime: GitHubCopilotRuntimeService,
    private readonly connections: OAuthConnectionsRepository,
    @Optional() @InjectDataSource() private readonly admissionDataSource?: DataSource,
  ) {}

  async *stream(input: {
    model: string;
    messages: ModelMessage[];
    systemPrompt: string;
    instructionBlocks: InstructionBlock[];
    tools: ToolSet;
    workingDirectory?: string;
    abortSignal?: AbortSignal;
    onProviderRequest?: () => Promise<void> | void;
    admissionTeamId?: string;
  }): AsyncGenerator<StreamChunk> {
    const admission = new InferencePhaseAdmission({
      team: input.admissionTeamId ?? 'github-copilot',
      provider: 'github-copilot-account',
      signal: input.abortSignal,
      journal: admissionJournalFor(this.admissionDataSource),
    });
    const client = this.runtime.createClient(input.workingDirectory);
    let session: CopilotSession | undefined;
    const queue = new AsyncChunkQueue();
    let latestUsage: { currentTokens: number; tokenLimit: number } | undefined;
    let failure: unknown;
    const toolNames = new Map<string, string>();
    try {
      await client.start();
      const auth = await client.getAuthStatus();
      if (!auth.isAuthenticated) throw new Error(auth.statusMessage || 'COPILOT_AUTH_REQUIRED: reconnect your GitHub Copilot account.');
      const tools = this.toCopilotTools(input.tools, input.abortSignal, admission);
      session = await client.createSession({
        model: input.model,
        streaming: true,
        enableSessionStore: false,
        memory: { enabled: false },
        skipCustomInstructions: true,
        tools,
        availableTools: tools.map((tool) => `custom:${tool.name}`),
        systemMessage: {
          mode: 'replace',
          content: [input.systemPrompt, ...input.instructionBlocks.map((block) => block.content)].filter((part) => part.trim()).join('\n\n'),
        },
        onPermissionRequest: approveAll,
      });

      const unsubscribe = session.on((event) => {
        if (event.agentId) return;
        if (event.type === 'assistant.message_delta') {
          queue.push({
            type: 'text-delta',
            id: event.data.messageId,
            text: event.data.deltaContent,
          } as StreamChunk);
        } else if (event.type === 'assistant.reasoning_delta') {
          queue.push({
            type: 'reasoning-delta',
            id: event.data.reasoningId,
            text: event.data.deltaContent,
          } as StreamChunk);
        } else if (event.type === 'tool.execution_start') {
          toolNames.set(event.data.toolCallId, event.data.toolName);
          queue.push({
            type: 'tool-call',
            toolCallId: event.data.toolCallId,
            toolName: event.data.toolName,
            input: event.data.arguments ?? {},
          } as StreamChunk);
        } else if (event.type === 'tool.execution_complete') {
          queue.push(
            event.data.success
              ? ({
                  type: 'tool-result',
                  toolCallId: event.data.toolCallId,
                  toolName: toolNames.get(event.data.toolCallId) ?? this.toolNameFromEvent(event),
                  input: {},
                  output: event.data.result?.detailedContent ?? event.data.result?.content ?? '',
                } as StreamChunk)
              : ({
                  type: 'tool-error',
                  toolCallId: event.data.toolCallId,
                  toolName: toolNames.get(event.data.toolCallId) ?? this.toolNameFromEvent(event),
                  input: {},
                  error: event.data.error?.message ?? 'Copilot tool execution failed',
                } as StreamChunk),
          );
        } else if (event.type === 'session.usage_info') {
          latestUsage = {
            currentTokens: event.data.currentTokens,
            tokenLimit: event.data.tokenLimit,
          };
        } else if (event.type === 'session.error') {
          failure = new Error(event.data.message);
          queue.push({ type: 'error', error: failure } as StreamChunk);
          queue.close();
        } else if (event.type === 'session.idle') {
          queue.push({
            type: 'finish',
            finishReason: event.data.aborted ? 'stop' : 'stop',
            rawFinishReason: event.data.aborted ? 'aborted' : 'idle',
            totalUsage: latestUsage
              ? ({
                  inputTokens: latestUsage.currentTokens,
                  outputTokens: undefined,
                  totalTokens: latestUsage.currentTokens,
                } as never)
              : ({
                  inputTokens: undefined,
                  outputTokens: undefined,
                  totalTokens: undefined,
                } as never),
            providerMetadata: latestUsage
              ? ({
                  githubCopilot: {
                    contextWindow: latestUsage.tokenLimit,
                    costStatus: 'unavailable',
                  },
                } as never)
              : undefined,
          } as unknown as StreamChunk);
          queue.close();
        }
      });

      const abort = () => void session?.abort().catch(() => undefined);
      input.abortSignal?.addEventListener('abort', abort, { once: true });
      try {
        await admission.enter();
        await input.onProviderRequest?.();
        input.abortSignal?.throwIfAborted();
        await session.send({ prompt: this.serializeMessages(input.messages) });
        while (true) {
          const next = await queue.next();
          if (next.done) break;
          yield next.value;
        }
        if (failure) throw failure;
      } finally {
        input.abortSignal?.removeEventListener('abort', abort);
        unsubscribe();
        await session.disconnect().catch(() => undefined);
      }
    } catch (error) {
      const status = this.runtime.connectionStatusForError(error);
      if (status) {
        const connection = await this.connections.findByProvider('github-copilot-account').catch(() => null);
        if (connection) await this.connections.updateStatus(connection.id, status).catch(() => undefined);
      }
      throw error;
    } finally {
      try {
        await admission.close();
      } finally {
        await this.runtime.stopClient(client);
      }
    }
  }

  private toCopilotTools(tools: ToolSet, abortSignal?: AbortSignal, admission?: InferencePhaseAdmission): CopilotTool[] {
    return Object.entries(tools).map(([name, tool]) => {
      const schema = asSchema(tool.inputSchema);
      return {
        name,
        description: tool.description,
        parameters: schema.jsonSchema,
        skipPermission: true,
        defer: 'never',
        overridesBuiltInTool: true,
        handler: async (args, invocation) => {
          if (!tool.execute) throw new Error(`Tool ${name} is declaration-only.`);
          await admission?.toolStarted(invocation.toolCallId);
          try {
            return await tool.execute(args, {
              toolCallId: invocation.toolCallId,
              messages: [],
              abortSignal: abortSignal ?? new AbortController().signal,
            });
          } finally {
            await admission?.toolFinished(invocation.toolCallId);
          }
        },
      } as CopilotTool;
    });
  }

  private serializeMessages(messages: ModelMessage[]): string {
    return messages
      .map((message) => {
        const content = typeof message.content === 'string' ? message.content : JSON.stringify(message.content);
        return `<${message.role}>\n${content}\n</${message.role}>`;
      })
      .join('\n\n');
  }

  private toolNameFromEvent(event: Extract<SessionEvent, { type: 'tool.execution_complete' }>): string {
    return event.data.toolDescription?.name ?? 'unknown_tool';
  }
}
