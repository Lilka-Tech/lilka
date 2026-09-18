import type { DecisionRequest, DecisionResult } from '../types/decision.types';

export abstract class DecisionModelContract {
  abstract decide(request: DecisionRequest): Promise<DecisionResult>;

  /** Whether this backend can evaluate speculative conditional branches in one request. */
  abstract supportsSpeculativeFanOut(): boolean;
}
