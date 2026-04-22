import { Injectable } from '@nestjs/common';
import type { TextStreamPart, ToolSet } from 'ai';
import type { SubagentStreamEvent } from '@/server/lilka/messages/domain/types/stream-events';
import type { DomainStreamChunk } from '@/server/shared/domain/types/stream-chunk.type';
import type { TaskProgressChunk } from '../../domain/types/task-progress-chunk.type';

export type TaskStreamChunk = TextStreamPart<ToolSet> | SubagentStreamEvent;

@Injectable()
export class TaskProgressChunkMapper {
  mapChunk(taskId: string, chunk: DomainStreamChunk): TaskProgressChunk | null {
    const narrowed = chunk as TaskStreamChunk;
    switch (narrowed.type) {
      case 'text-delta':
        return { taskId, type: 'text-delta', text: narrowed.text };
      case 'reasoning-delta':
        return { taskId, type: 'reasoning', text: narrowed.text };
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
}
