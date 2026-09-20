import type { DecisionRequest, DecisionResult } from '../types/decision.types';

export abstract class DecisionModelContract {
  abstract decide(request: DecisionRequest): Promise<DecisionResult>;

  /** Optional adapter metadata; omission must never imply confidence support. */
  capabilities?(): { confidence?: boolean };

  /** Whether this backend can evaluate speculative conditional branches in one request. */
  abstract supportsSpeculativeFanOut(): boolean;
}
