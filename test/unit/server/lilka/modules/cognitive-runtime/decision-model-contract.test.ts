import { describe, expect, test } from 'bun:test';
import {
  assertDecisionRequestSupported,
  type DecisionModelContract,
  decisionProviderCapabilities,
} from '@/server/lilka/cognitive-runtime/domain/contracts/decision-model.contract';
import type { DecisionRequest } from '@/server/lilka/cognitive-runtime/domain/types/decision.types';

const request = (kind: 'choice' | 'score' | 'noul'): DecisionRequest => ({
  domain: 'knowledge_gate',
  state: { stateVersion: 's1', availableTools: [], permissions: { toolUseMode: 'none', toolPermissionCount: 0 } },
  space: {
    domain: 'knowledge_gate',
    candidateSetVersion: 'c1',
    questions: [
      kind === 'choice'
        ? { id: 'q', kind, instruction: 'choose', options: [{ id: 'a', label: 'A', kind: 'answer' }] }
        : kind === 'score'
          ? { id: 'q', kind, instruction: 'score', levels: [{ id: 'one', label: 'One', value: 1 }] }
          : { id: 'q', kind, instruction: 'evaluate', proposition: 'It is relevant' },
    ],
  },
});

describe('DecisionModelContract capabilities', () => {
  test('uses conservative deterministic capabilities for a legacy adapter', () => {
    const adapter = { decide: async () => ({}) as never, supportsSpeculativeFanOut: () => false } satisfies DecisionModelContract;

    expect(decisionProviderCapabilities(adapter)).toEqual({
      protocolVersion: 'legacy-choice-v1',
      questionKinds: ['choice'],
      maxBatchSize: Number.MAX_SAFE_INTEGER,
      confidence: { supported: false },
      speculativeFanOut: false,
    });
  });

  test('rejects an unsupported kind before invoking inference', () => {
    let inferenceCalls = 0;
    const adapter = {
      decide: async () => {
        inferenceCalls += 1;
        return {} as never;
      },
      supportsSpeculativeFanOut: () => false,
    } satisfies DecisionModelContract;

    expect(() => assertDecisionRequestSupported(adapter, request('score'))).toThrow('decision_question_kind_unsupported:q:score');
    expect(inferenceCalls).toBe(0);
  });
});
