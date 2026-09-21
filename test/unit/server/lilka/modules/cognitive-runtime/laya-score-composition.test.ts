import { afterEach, expect, test } from 'bun:test';
import { TypedDecisionQuestionService } from '@/server/lilka/cognitive-runtime/domain/services/typed-decision-question.service';
import type { DecisionQuestion } from '@/server/lilka/cognitive-runtime/domain/types/decision.types';
import { JevDecisionModelAdapter } from '@/server/lilka/cognitive-runtime/outbound/adapters/jev-decision-model.adapter';

const previousFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = previousFetch;
});

test('adapter score composes with domain normalization on a nonuniform named scale', async () => {
  globalThis.fetch = (async () =>
    Response.json({
      answers: {
        relevance: { type: 'score', score: 1.6, legend: { 0: 'Low', 1: 'Medium', 2: 'High' }, probabilities: { 0: 0.1, 1: 0.2, 2: 0.7 }, confidence: 0.8 },
      },
    })) as typeof fetch;
  const question: DecisionQuestion = {
    id: 'relevance',
    kind: 'score',
    instruction: 'Evaluate relevance',
    levels: [
      { id: 'low', label: 'Low', value: 0 },
      { id: 'mid', label: 'Medium', value: 5 },
      { id: 'high', label: 'High', value: 100 },
    ],
  };
  const result = await new JevDecisionModelAdapter({ warn() {} } as any).decide({
    domain: 'knowledge_gate',
    state: { stateVersion: 'v1', availableTools: [], permissions: { toolUseMode: 'direct', toolPermissionCount: 0 } },
    space: { domain: 'knowledge_gate', candidateSetVersion: 'v1', questions: [question] },
    backendConfig: { backend: 'laya', endpoint: 'http://127.0.0.1:1235/v1/systemone' },
  });
  const normalized = new TypedDecisionQuestionService().normalizeBatch([question], result.answers!, { threshold: 0.5, lowConfidenceAction: 'abstain' });
  expect(normalized).toEqual([
    {
      questionId: 'relevance',
      kind: 'score',
      expected: 71,
      legend: question.levels,
      probabilities: { low: 0.1, mid: 0.2, high: 0.7 },
      confidence: 0.8,
      disposition: 'qualified',
      qualification: { threshold: 0.5, signal: 0.8, source: 'confidence' },
    },
  ]);
});
