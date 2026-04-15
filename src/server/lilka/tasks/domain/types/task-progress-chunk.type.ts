/**
 * Internal domain event payload for task progress streaming. Emitted by
 * `TaskStreamService`; consumed by `TaskProgressChunkMapper` and the tRPC
 * progress subscription. For the boundary-level Zod schema / response
 * shape, see `inbound/response-dtos/task.response-dto.ts`.
 */
export interface TaskProgressChunk {
  taskId: string;
  stepId?: string;
  stepName?: string;
  type:
    | 'text-delta'
    | 'reasoning'
    | 'tool-call'
    | 'tool-result'
    | 'step-start'
    | 'step-done'
    | 'quality-gate-result'
    | 'error';
  text?: string;
  toolName?: string;
  args?: unknown;
  result?: unknown;
  passed?: boolean;
  feedback?: string;
  attempt?: number;
  maxRetries?: number;
  returnToStepId?: string;
}
