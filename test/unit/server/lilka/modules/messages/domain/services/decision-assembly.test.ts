import { describe, expect, test } from 'bun:test';
import { conditionsHold, type DecisionAnswerMap, evaluateAssembly, evaluateCondition } from '@/server/lilka/messages/domain/services/decision-assembly';
import type { DecisionGraphAssembly, DecisionGraphCondition } from '@/server/shared/types/decision-graph';

const answers: DecisionAnswerMap = {
  urgent: { kind: 'noul', probabilityTrue: 0.9 },
  calm: { kind: 'noul', probabilityTrue: 0.2 },
  risk: { kind: 'score', expected: 3, confidence: 0.7, probabilities: { 0: 0.1, 3: 0.9 } },
  lowrisk: { kind: 'score', expected: 1, probabilities: { 0: 0.5, 1: 0.5 } },
  tool: { kind: 'choice', selectedId: 'tool:deploy', confidence: 0.85 },
  plain: { kind: 'choice', selectedId: 'b' },
  gone: { kind: 'abstain' },
  broke: { kind: 'error' },
};

describe('decision assembly — condition evaluation', () => {
  test('noulAtLeast holds only when the noul probability meets the threshold', () => {
    expect(evaluateCondition({ questionId: 'urgent', kind: 'noulAtLeast', threshold: 0.8 }, answers)).toBe(true);
    expect(evaluateCondition({ questionId: 'calm', kind: 'noulAtLeast', threshold: 0.8 }, answers)).toBe(false);
  });
  test('noulAtLeast fails against a non-noul answer', () =>
    expect(evaluateCondition({ questionId: 'risk', kind: 'noulAtLeast', threshold: 0.1 }, answers)).toBe(false));
  test('scoreAtLeast holds only when the expected score meets the level', () => {
    expect(evaluateCondition({ questionId: 'risk', kind: 'scoreAtLeast', level: 3 }, answers)).toBe(true);
    expect(evaluateCondition({ questionId: 'lowrisk', kind: 'scoreAtLeast', level: 3 }, answers)).toBe(false);
  });
  test('choiceIs holds only for the selected option id', () => {
    expect(evaluateCondition({ questionId: 'plain', kind: 'choiceIs', optionId: 'b' }, answers)).toBe(true);
    expect(evaluateCondition({ questionId: 'plain', kind: 'choiceIs', optionId: 'a' }, answers)).toBe(false);
  });
  test('confidenceAtLeast holds for a choice/score whose confidence meets the threshold', () => {
    expect(evaluateCondition({ questionId: 'tool', kind: 'confidenceAtLeast', threshold: 0.8 }, answers)).toBe(true);
    expect(evaluateCondition({ questionId: 'risk', kind: 'confidenceAtLeast', threshold: 0.9 }, answers)).toBe(false);
  });
  test('confidenceAtLeast fails when confidence is absent (never silently passes)', () =>
    expect(evaluateCondition({ questionId: 'plain', kind: 'confidenceAtLeast', threshold: 0.1 }, answers)).toBe(false));
  test('every condition fails against an abstain / error / missing answer', () => {
    const kinds: DecisionGraphCondition[] = [
      { questionId: 'gone', kind: 'noulAtLeast', threshold: 0 },
      { questionId: 'broke', kind: 'scoreAtLeast', level: 0 },
      { questionId: 'gone', kind: 'choiceIs', optionId: 'b' },
      { questionId: 'missing', kind: 'confidenceAtLeast', threshold: 0 },
    ];
    for (const condition of kinds) expect(evaluateCondition(condition, answers)).toBe(false);
  });
});

describe('decision assembly — AND semantics', () => {
  test('an empty/absent when list is vacuously true', () => {
    expect(conditionsHold(undefined, answers)).toBe(true);
    expect(conditionsHold([], answers)).toBe(true);
  });
  test('a when list is the AND of its conditions', () => {
    expect(
      conditionsHold(
        [
          { questionId: 'urgent', kind: 'noulAtLeast', threshold: 0.8 },
          { questionId: 'risk', kind: 'scoreAtLeast', level: 3 },
        ],
        answers,
      ),
    ).toBe(true);
    expect(
      conditionsHold(
        [
          { questionId: 'urgent', kind: 'noulAtLeast', threshold: 0.8 },
          { questionId: 'risk', kind: 'scoreAtLeast', level: 4 },
        ],
        answers,
      ),
    ).toBe(false);
  });
});

describe('decision assembly — route precedence and tool gates', () => {
  const assembly: DecisionGraphAssembly = {
    routes: [
      { id: 'escalate', when: [{ questionId: 'risk', kind: 'scoreAtLeast', level: 5 }], to: 'escalateEnd' },
      { id: 'review', when: [{ questionId: 'urgent', kind: 'noulAtLeast', threshold: 0.8 }], to: 'reviewEnd' },
      { id: 'auto', when: [{ questionId: 'plain', kind: 'choiceIs', optionId: 'b' }], to: 'autoEnd' },
    ],
    toolPlans: [
      { id: 'always', toolRef: { kind: 'fixed', toolId: 'log' }, arguments: {} },
      { id: 'gated', toolRef: { kind: 'fixed', toolId: 'deploy' }, arguments: {}, when: [{ questionId: 'tool', kind: 'confidenceAtLeast', threshold: 0.8 }] },
      { id: 'blocked', toolRef: { kind: 'fixed', toolId: 'rollback' }, arguments: {}, when: [{ questionId: 'calm', kind: 'noulAtLeast', threshold: 0.8 }] },
    ],
  };

  test('the FIRST matching route wins by declared order (precedence)', () => {
    // `escalate` does not match (risk=3 < 5); `review` matches first (urgent>=0.8) and wins over `auto`.
    expect(evaluateAssembly(assembly, answers).route).toEqual({ id: 'review' });
  });
  test('no matching route yields null', () => {
    const quiet: DecisionAnswerMap = {
      urgent: { kind: 'noul', probabilityTrue: 0.1 },
      plain: { kind: 'choice', selectedId: 'a' },
      risk: { kind: 'score', expected: 0, probabilities: { 0: 1 } },
    };
    expect(evaluateAssembly(assembly, quiet).route).toBeNull();
  });
  test('tool plans keep only those whose gates hold, in DECLARED order (no-when always runs)', () => {
    const kept = evaluateAssembly(assembly, answers).toolPlans.map((plan) => plan.id);
    expect(kept).toEqual(['always', 'gated']);
  });
  test('an absent assembly yields no route and no plans', () => expect(evaluateAssembly(undefined, answers)).toEqual({ route: null, toolPlans: [] }));
});
