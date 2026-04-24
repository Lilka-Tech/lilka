import { Injectable } from '@nestjs/common';
import type { TextStreamPart, ToolSet } from 'ai';
import type { SubagentStreamEvent } from '@/server/lilka/messages/domain/dtos/messages.dto';
import type { DomainStreamChunk } from '@/server/shared/types/stream-chunk.type';
import type { TaskProgressChunk } from '../../domain/dtos/task.dto';

export type TaskStreamChunk = TextStreamPart<ToolSet> | SubagentStreamEvent;

@Injectable()
export class TaskProgressChunkMapper {
  mapChunk(taskId: string, chunk: DomainStreamChunk): TaskProgressChunk | null {
    const narrowed = chunk as TaskStreamChunk;
    switch (narrowed.type) {
      case 'text-delta':
        return { taskId, type: 'text-delta', text: this.extractText(narrowed) };
      case 'reasoning-delta':
        return { taskId, type: 'reasoning', text: this.extractText(narrowed) };
      case 'tool-call':
        return {
          taskId,
          type: 'tool-call',
          toolName: narrowed.toolName,
          args: narrowed.input,
        };
      case 'tool-result':
        return {
          taskId,
          type: 'tool-result',
          toolName: narrowed.toolName,
          result: narrowed.output,
        };
      case 'error':
        return {
          taskId,
          type: 'error',
          text: String(narrowed.error ?? ''),
        };
      default:
        return null;
    }
  }

  private extractText(chunk: unknown): string {
    const c = chunk as { text?: string; textDelta?: string; delta?: string };
    return c.text ?? c.textDelta ?? c.delta ?? '';
  }
}
