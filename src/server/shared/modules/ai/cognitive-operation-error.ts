import type { CognitiveEngineRef, CognitiveOperation } from '../../types/cognitive-policy';

export class CognitiveOperationUnsupportedError extends Error {
  readonly code = 'COGNITIVE_OPERATION_UNSUPPORTED';

  constructor(
    readonly operation: CognitiveOperation,
    readonly reason: string,
    readonly engine?: CognitiveEngineRef,
  ) {
    super(`COGNITIVE_OPERATION_UNSUPPORTED: ${operation}: ${reason}`);
    this.name = 'CognitiveOperationUnsupportedError';
  }
}
