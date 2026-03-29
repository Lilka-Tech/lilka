import type { TaskProgressChunk } from './task-stream.service';
import type { AppExecutionStreamChunk } from '@/shared/stream-events';
import { getStreamText } from '@/shared/stream-events';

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
    case 'quality-gate-result':
      return {
        taskId,
        type: 'quality-gate-result',
        stepId: chunk.stepId,
        passed: chunk.passed,
        feedback: chunk.feedback,
        attempt: chunk.attempt,
        maxRetries: chunk.maxRetries,
        returnToStepId: chunk.returnToStepId,
      };
    default:
      return null;
  }
}
