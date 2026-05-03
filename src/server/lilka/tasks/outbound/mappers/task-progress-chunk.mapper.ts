import { Injectable } from '@nestjs/common';
import type { DomainStreamChunk } from '@/server/shared/types/stream-chunk.type';
import type { TaskProgressChunk } from '../../domain/dtos/task.dto';

type MappableStreamChunk = DomainStreamChunk & {
  args?: unknown;
  error?: unknown;
  input?: unknown;
  output?: unknown;
  result?: unknown;
  toolName?: string;
};

export type TaskStreamChunk = MappableStreamChunk;

@Injectable()
export class TaskProgressChunkMapper {
  mapChunk(taskId: string, chunk: DomainStreamChunk): TaskProgressChunk | null {
    const narrowed = chunk as MappableStreamChunk;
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
          args: narrowed.input ?? narrowed.args,
        };
      case 'tool-result':
        return {
          taskId,
          type: 'tool-result',
          toolName: narrowed.toolName,
          result: narrowed.output ?? narrowed.result,
        };
      case 'tool-output-available':
        return {
          taskId,
          type: 'tool-result',
          toolName: narrowed.toolName,
          result: narrowed.output,
        };
      case 'tool-output-error':
      case 'tool-output-denied':
        return {
          taskId,
          type: 'tool-result',
          toolName: narrowed.toolName,
          result: { error: String(narrowed.error ?? narrowed.output ?? 'Tool execution failed') },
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
