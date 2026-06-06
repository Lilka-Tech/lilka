import { createInterface } from 'node:readline';
import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { MessageRole } from '@/server/shared/enums/conversations/message-role.enum';
import type { AssistantGenerationResult, MessageStreamChunk, StoredStreamPart } from '@/server/shared/types/message-generation.type';
import type { MessageEntity } from '../../domain/entities/message.entity';
import { AcpProcessManager } from './acp-process-manager.adapter';

type JsonRpcRequest = {
  jsonrpc: '2.0';
  id: number;
  method: string;
  params?: Record<string, unknown>;
};

type JsonRpcMessage = {
  jsonrpc?: string;
  id?: number;
  method?: string;
  params?: Record<string, unknown>;
  result?: unknown;
  error?: unknown;
};

@Injectable()
export class AcpStreamAdapter {
  constructor(
    private readonly processManager: AcpProcessManager,
    @InjectPinoLogger(AcpStreamAdapter.name)
    private readonly logger: PinoLogger,
  ) {}

  async *generateStream(params: {
    agent: AgentEntity;
    history: MessageEntity[];
    userPrompt: string;
    workspaceCwd?: string;
    abortSignal?: AbortSignal;
  }): AsyncGenerator<MessageStreamChunk, AssistantGenerationResult, unknown> {
    const { agent, history, userPrompt, workspaceCwd, abortSignal } = params;
    const acpProcess = this.processManager.spawn(agent, abortSignal);
    const rl = createInterface({ input: acpProcess.stdout as NodeJS.ReadableStream });
    const iterator = rl[Symbol.asyncIterator]();
    const streamParts: StoredStreamPart[] = [];
    let requestId = 0;
    let accumulatedText = '';
    let stderrOutput = '';

    const writeRequest = (method: string, requestParams: Record<string, unknown>): JsonRpcRequest => {
      const request: JsonRpcRequest = {
        jsonrpc: '2.0',
        id: requestId++,
        method,
        params: requestParams,
      };
      acpProcess.stdin.write(`${JSON.stringify(request)}\n`);
      return request;
    };

    const writeResponseError = (id: number, method?: string) => {
      acpProcess.stdin.write(
        `${JSON.stringify({
          jsonrpc: '2.0',
          id,
          error: {
            code: -32601,
            message: `Lilka ACP client does not implement ${method ?? 'this method'}`,
          },
        })}\n`,
      );
    };

    acpProcess.stderr.on('data', (chunk: Buffer) => {
      stderrOutput += chunk.toString();
    });

    try {
      const initializeRequest = writeRequest('initialize', {
        protocolVersion: 1,
        clientCapabilities: {},
        clientInfo: {
          name: 'lilka',
          title: 'Lilka',
          version: '0.0.0',
        },
      });
      await this.readUntilResponse(iterator, initializeRequest, writeResponseError);

      const sessionRequest = writeRequest('session/new', {
        cwd: workspaceCwd || process.cwd(),
        mcpServers: [],
      });
      const sessionResult = await this.readUntilResponse(iterator, sessionRequest, writeResponseError);
      const sessionId = this.extractSessionId(sessionResult);

      const promptRequest = writeRequest('session/prompt', {
        sessionId,
        prompt: [{ type: 'text', text: this.buildPrompt(history, userPrompt) }],
      });

      for await (const chunk of this.readPromptTurn(iterator, promptRequest, writeResponseError)) {
        streamParts.push(chunk);
        if (chunk.type === 'text-delta') accumulatedText += chunk.text;
        yield chunk;
      }

      acpProcess.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: requestId++, method: 'session/close', params: { sessionId } })}\n`);
      yield { type: 'finish', finishReason: 'stop' };
    } finally {
      rl.close();
      acpProcess.kill();
    }

    if (stderrOutput.trim()) {
      this.logger.warn(`ACP stderr: ${stderrOutput.trim()}`);
    }

    return {
      text: accumulatedText,
      streamParts,
      finishReason: 'stop',
    };
  }

  private async readUntilResponse(
    iterator: AsyncIterator<string>,
    request: JsonRpcRequest,
    writeResponseError: (id: number, method?: string) => void,
  ): Promise<unknown> {
    while (true) {
      const next = await iterator.next();
      if (next.done) throw new Error(`ACP process exited before ${request.method} completed`);
      const message = this.parseMessage(next.value);
      if (!message) continue;

      if (typeof message.id === 'number' && message.method) {
        writeResponseError(message.id, message.method);
        continue;
      }

      if (message.id === request.id) {
        if (message.error) throw new Error(`ACP ${request.method} failed: ${JSON.stringify(message.error)}`);
        return message.result;
      }
    }
  }

  private async *readPromptTurn(
    iterator: AsyncIterator<string>,
    request: JsonRpcRequest,
    writeResponseError: (id: number, method?: string) => void,
  ): AsyncGenerator<MessageStreamChunk> {
    while (true) {
      const next = await iterator.next();
      if (next.done) throw new Error('ACP process exited before session/prompt completed');
      const message = this.parseMessage(next.value);
      if (!message) continue;

      if (typeof message.id === 'number' && message.method) {
        writeResponseError(message.id, message.method);
        continue;
      }

      if (message.method === 'session/update') {
        const text = this.extractTextDelta(message.params?.update);
        if (text) yield { type: 'text-delta', text };
        continue;
      }

      if (message.id === request.id) {
        if (message.error) throw new Error(`ACP session/prompt failed: ${JSON.stringify(message.error)}`);
        return;
      }
    }
  }

  private parseMessage(line: string): JsonRpcMessage | null {
    if (!line.trim()) return null;
    try {
      return JSON.parse(line) as JsonRpcMessage;
    } catch {
      return {
        jsonrpc: '2.0',
        method: 'session/update',
        params: {
          update: {
            sessionUpdate: 'agent_message_chunk',
            content: { type: 'text', text: line },
          },
        },
      };
    }
  }

  private extractSessionId(result: unknown): string {
    if (result && typeof result === 'object' && 'sessionId' in result && typeof result.sessionId === 'string') {
      return result.sessionId;
    }
    throw new Error(`ACP session/new response did not include sessionId: ${JSON.stringify(result)}`);
  }

  private extractTextDelta(update: unknown): string {
    if (!update || typeof update !== 'object') return '';
    const candidate = update as Record<string, unknown>;
    if (candidate.sessionUpdate !== 'agent_message_chunk' && candidate.sessionUpdate !== 'agent_message_delta') return '';
    return this.extractText(candidate.content);
  }

  private extractText(value: unknown): string {
    if (!value) return '';
    if (typeof value === 'string') return value;
    if (Array.isArray(value)) return value.map((item) => this.extractText(item)).join('');
    if (typeof value !== 'object') return '';
    const record = value as Record<string, unknown>;
    if (typeof record.text === 'string') return record.text;
    if ('content' in record) return this.extractText(record.content);
    return '';
  }

  private buildPrompt(history: MessageEntity[], userPrompt: string): string {
    const messages = history.map((msg) => ({
      role: msg.role as string,
      content: typeof msg.content === 'string' ? msg.content : JSON.stringify(msg.content),
    }));
    messages.push({ role: MessageRole.USER, content: userPrompt });
    return messages.map((message) => `${message.role}: ${message.content}`).join('\n\n');
  }
}
