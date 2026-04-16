import { Injectable } from '@nestjs/common';
import type { TextStreamPart, ToolSet } from 'ai';
import type { AppStreamToolApprovalRequest, SubagentStreamEvent } from '@/server/lilka/messages/domain/types/stream-events';
import { TaskProgressMapperContract } from '../../domain/contracts/task-progress-mapper.contract';
import type { TaskProgressChunk } from '../../domain/types/task-progress-chunk.type';

export type TaskStreamChunk = TextStreamPart<ToolSet> | SubagentStreamEvent | AppStreamToolApprovalRequest;

@Injectable()
export class TaskProgressChunkMapper extends TaskProgressMapperContract {
  mapChunk(taskId: string, chunk: TaskStreamChunk): TaskProgressChunk | null {
    switch (chunk.type) {
      case 'text-delta':
        return { taskId, type: 'text-delta', text: chunk.text };
      case 'reasoning-delta':
        return { taskId, type: 'reasoning', text: chunk.text };
      case 'tool-call':
        return {
          taskId,
          type: 'tool-call',
          toolName: chunk.toolName,
          args: chunk.input,
        };
      case 'tool-result':
        return {
          taskId,
          type: 'tool-result',
          toolName: chunk.toolName,
          result: chunk.output,
        };
      case 'error':
        return {
          taskId,
          type: 'error',
          text: String(chunk.error ?? ''),
        };
      default:
        return null;
    }
  }
}
