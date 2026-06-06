import { createInterface } from 'node:readline';
import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import type { AssistantGenerationResult, MessageStreamChunk } from '@/server/shared/types/message-generation.type';
import { MessageRole } from '@/server/shared/enums/conversations/message-role.enum';
import type { MessageEntity } from '../../domain/entities/message.entity';
import { AcpProcessManager } from './acp-process-manager.adapter';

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
    abortSignal?: AbortSignal;
  }): AsyncGenerator<MessageStreamChunk, AssistantGenerationResult, unknown> {
    const { agent, history, userPrompt, abortSignal } = params;
    const acpProcess = this.processManager.spawn(agent, abortSignal);

    const input = JSON.stringify({
      messages: this.buildMessages(history, userPrompt),
    });

    acpProcess.stdin.write(`${input}\n`);
    acpProcess.stdin.end();

    const rl = createInterface({ input: acpProcess.stdout as NodeJS.ReadableStream });
    let accumulatedText = '';
    let stderrOutput = '';

    acpProcess.stderr.on('data', (chunk: Buffer) => {
      stderrOutput += chunk.toString();
    });

    try {
      for await (const line of rl) {
        if (!line.trim()) continue;

        try {
          const chunk = JSON.parse(line) as MessageStreamChunk;

          if (chunk.type === 'text-delta') {
            accumulatedText += chunk.text;
          }

          yield chunk;

          if (chunk.type === 'finish') break;
        } catch {
          // Non-JSON line treated as raw text
          accumulatedText += line;
          yield { type: 'text-delta', text: line };
        }
      }
    } finally {
      rl.close();
      acpProcess.kill();
    }

    if (stderrOutput.trim()) {
      this.logger.warn(`ACP stderr: ${stderrOutput.trim()}`);
    }

    return {
      text: accumulatedText,
      streamParts: [],
      finishReason: 'stop',
    };
  }

  private buildMessages(history: MessageEntity[], userPrompt: string): Array<{ role: string; content: string }> {
    const messages = history.map((msg) => ({
      role: msg.role as string,
      content: typeof msg.content === 'string' ? msg.content : JSON.stringify(msg.content),
    }));
    messages.push({ role: MessageRole.USER, content: userPrompt });
    return messages;
  }
}
