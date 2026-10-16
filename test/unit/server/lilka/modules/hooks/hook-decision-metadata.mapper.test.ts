import { describe, expect, test } from 'bun:test';
import { decisionAnswersToHookMetadata } from '@/server/lilka/hooks/domain/services/hook-decision-metadata.mapper';

describe('decisionAnswersToHookMetadata', () => {
  test('maps noul probability to decision path metadata', () => {
    expect(decisionAnswersToHookMetadata({ run_gate: { kind: 'noul', probabilityTrue: 0.82 } })).toEqual({
      run_gate: { probability: 0.82 },
    });
  });

  test('skips abstain answers', () => {
    expect(decisionAnswersToHookMetadata({ run_gate: { kind: 'abstain' } })).toEqual({});
  });
});
