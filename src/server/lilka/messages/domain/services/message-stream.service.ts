import { EventEmitter, on } from 'node:events';
import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import type { DomainLanguageModelUsage, MessageStreamChunk } from '@/server/shared/types/message-generation.type';

export type TaskMessageStreamChunk =
  | ((MessageStreamChunk | { type: 'error'; error: string } | { type: 'finish'; finishReason?: string | null; totalUsage?: DomainLanguageModelUsage }) & {
      taskId?: string;
      stepId?: string;
      messageId?: string;
    });

@Injectable()
export class MessageStreamService {
  private readonly emitter = new EventEmitter();

  constructor(private readonly logger: PinoLogger) {
    this.emitter.setMaxListeners(100);
  }

  publishTaskMessageChunk(taskId: string, chunk: TaskMessageStreamChunk): void {
    const type = 'type' in chunk ? chunk.type : 'unknown';
    this.logger.info(`taskId="${taskId}", type="${type}"`);
    this.emitter.emit(this.taskEventName(taskId), { ...chunk, taskId });
  }

  async *subscribeToTaskMessages(taskId: string, signal?: AbortSignal): AsyncIterable<TaskMessageStreamChunk> {
    this.logger.info(`taskId="${taskId}"`);
    const iterator = on(this.emitter, this.taskEventName(taskId)) as AsyncIterableIterator<[TaskMessageStreamChunk]>;
    const abortCleanup = () => {
      iterator.return?.();
    };

    signal?.addEventListener('abort', abortCleanup);

    try {
      for await (const [chunk] of iterator) {
        yield chunk;
        if (chunk.type === 'error' || chunk.type === 'finish') break;
      }
    } finally {
      signal?.removeEventListener('abort', abortCleanup);
      await iterator.return?.(undefined);
    }
  }

  private taskEventName(taskId: string): string {
    return `message.task.${taskId}`;
  }
}
