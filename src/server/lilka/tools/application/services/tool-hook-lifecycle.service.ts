import { toolExecutionFailureCode } from '@/server/shared/helpers/tool-execution-outcome';
import { randomUUID } from 'node:crypto';

export type ToolLifecyclePhase = 'before' | 'after' | 'error' | 'cancel';

export interface ToolLifecycleEvent {
  boundary: 'tool';
  phase: ToolLifecyclePhase;
  toolCallId: string;
  toolName: string;
  status: 'pending' | 'completed' | 'failed' | 'cancelled';
  errorCode: string | null;
}

interface ExecuteToolInput<T> {
  toolName: string;
  authorize: () => void | Promise<void>;
  execute: () => T | Promise<T>;
  transformResult?: (result: T) => T | Promise<T>;
  signal?: AbortSignal;
  toolCallId?: string;
  emit: (event: ToolLifecycleEvent) => void | Promise<void>;
}

export class ToolHookLifecycleService {
  async execute<T>(input: ExecuteToolInput<T>): Promise<T> {
    const toolCallId = input.toolCallId ?? randomUUID();
    await input.emit(event('before', toolCallId, input.toolName, 'pending', null));
    let errorPhaseEmitted = false;
    try {
      this.throwIfCancelled(input.signal);
      await input.authorize();
      this.throwIfCancelled(input.signal);
      const executedResult = await input.execute();
      this.throwIfCancelled(input.signal);
      const result = input.transformResult ? await input.transformResult(executedResult) : executedResult;
      this.throwIfCancelled(input.signal);
      const failureCode = toolExecutionFailureCode(result);
      errorPhaseEmitted = failureCode !== null;
      await input.emit(event(failureCode ? 'error' : 'after', toolCallId, input.toolName, failureCode ? 'failed' : 'completed', failureCode));
      return result;
    } catch (error) {
      if (errorPhaseEmitted) throw error;
      if (isCancellation(error, input.signal)) {
        await input.emit(event('cancel', toolCallId, input.toolName, 'cancelled', 'TOOL_CALL_CANCELLED'));
      } else {
        await input.emit(event('error', toolCallId, input.toolName, 'failed', stableCode(error)));
      }
      throw error;
    }
  }

  private throwIfCancelled(signal?: AbortSignal): void {
    if (!signal?.aborted) return;
    throw signal.reason instanceof Error ? signal.reason : new DOMException('Tool call cancelled', 'AbortError');
  }
}

function event(
  phase: ToolLifecyclePhase,
  toolCallId: string,
  toolName: string,
  status: ToolLifecycleEvent['status'],
  errorCode: string | null,
): ToolLifecycleEvent {
  return { boundary: 'tool', phase, toolCallId, toolName, status, errorCode };
}

function isCancellation(error: unknown, signal?: AbortSignal): boolean {
  return signal?.aborted === true || (error instanceof Error && error.name === 'AbortError');
}

function stableCode(error: unknown): string {
  if (error instanceof Error && /^[A-Z][A-Z0-9_]+$/.test(error.message)) return error.message;
  return 'TOOL_CALL_FAILED';
}
