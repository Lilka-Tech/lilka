import type { EngineRef } from '../../types/execution-sequence';

export class EngineOperationUnsupportedError extends Error {
  readonly code = 'ENGINE_OPERATION_UNSUPPORTED';

  constructor(
    readonly operation: string,
    readonly reason: string,
    readonly engine?: EngineRef,
  ) {
    super(`ENGINE_OPERATION_UNSUPPORTED: ${operation}: ${reason}`);
    this.name = 'EngineOperationUnsupportedError';
  }
}
