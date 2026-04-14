import { Injectable } from '@nestjs/common';
import { StreamTextHelper } from '@/server/lilka/messages/domain/helpers/stream-text.helper';
import type { AppExecutionStreamChunk } from '@/server/lilka/messages/domain/types/stream-events';
import type { TaskProgressChunk } from '../../domain/services/task-stream.service';

@Injectable()
export class TaskProgressChunkMapper {
  mapChunk(taskId: string, chunk: AppExecutionStreamChunk): TaskProgressChunk | null {
    switch (chunk.type) {
      case 'text-delta':
        return { taskId, type: 'text-delta', text: StreamTextHelper.getStreamText(chunk) };
      case 'reasoning-delta':
        return { taskId, type: 'reasoning', text: StreamTextHelper.getStreamText(chunk) };
      case 'tool-call':
        return {
          taskId,
          type: 'tool-call',
          toolName: chunk.toolName,
          args: chunk.args ?? chunk.input,
        };
      case 'tool-result':
        return {
          taskId,
          type: 'tool-result',
          toolName: chunk.toolName,
          result: chunk.result,
        };
      case 'error':
        return {
          taskId,
          type: 'error',
          text: String(chunk.errorText ?? chunk.error ?? ''),
        };
      default:
        return null;
    }
  }
}
