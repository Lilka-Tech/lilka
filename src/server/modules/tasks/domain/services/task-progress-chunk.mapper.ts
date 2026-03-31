import type { TaskProgressChunk } from './task-stream.service';
import type { AppExecutionStreamChunk } from '@/server/modules/messages/domain/types/stream-events';
import { getStreamText } from '@/server/modules/messages/domain/types/stream-events';

export function mapChunkToTaskProgress(
  taskId: string,
  chunk: AppExecutionStreamChunk,
): TaskProgressChunk | null {
  switch (chunk.type) {
    case 'text-delta':
      return { taskId, type: 'text-delta', text: getStreamText(chunk) };
    case 'reasoning-delta':
      return { taskId, type: 'reasoning', text: getStreamText(chunk) };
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
    case 'usage':
      return {
        taskId,
        type: 'usage',
        promptTokens: chunk.promptTokens,
        completionTokens: chunk.completionTokens,
        totalTokens: chunk.totalTokens,
        totalCost: chunk.totalCost,
      };
    default:
      return null;
  }
}
