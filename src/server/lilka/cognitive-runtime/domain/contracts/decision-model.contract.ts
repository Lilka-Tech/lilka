import type { DecisionQuestion, DecisionRequest, DecisionResult } from '../types/decision.types';

export type DecisionProviderCapabilities = {
  protocolVersion: string;
  questionKinds: Array<DecisionQuestion['kind']>;
  maxBatchSize: number;
  maxContextTokens?: number | null;
  confidence: { supported: boolean; semantics?: string };
  speculativeFanOut: boolean;
};

export function decisionProviderCapabilities(adapter: DecisionModelContract): DecisionProviderCapabilities {
  return (
    adapter.capabilities?.() ?? {
      protocolVersion: 'legacy-choice-v1',
      questionKinds: ['choice'],
      maxBatchSize: Number.MAX_SAFE_INTEGER,
      confidence: { supported: false },
      speculativeFanOut: adapter.supportsSpeculativeFanOut(),
    }
  );
}

export function assertDecisionRequestSupported(adapter: DecisionModelContract, request: DecisionRequest): void {
  const capabilities = decisionProviderCapabilities(adapter);
  const unsupported = request.space.questions.find((question) => !capabilities.questionKinds.includes(question.kind));
  if (unsupported) throw new Error(`decision_question_kind_unsupported:${unsupported.id}:${unsupported.kind}`);
  if (request.space.questions.length > capabilities.maxBatchSize) throw new Error('decision_batch_size_unsupported');
}

export abstract class DecisionModelContract {
  abstract decide(request: DecisionRequest): Promise<DecisionResult>;

  /** Pure codec inspection. Must be the same mapper used by decide(), without network access. */
  inspectRequest?(request: DecisionRequest): {
    wire: unknown;
    normalization: unknown;
  };

  /** Optional for legacy adapters; omission conservatively means one choice without confidence. */
  capabilities?(): DecisionProviderCapabilities;

  /** Whether this backend can evaluate speculative conditional branches in one request. */
  abstract supportsSpeculativeFanOut(): boolean;
}
