import { describe, expect, test } from 'bun:test';
import { type DecisionQuestion, TypeSafeQuestionCodec } from '@/server/lilka/messages/outbound/adapters/typesafe-question.codec';

const codec = new TypeSafeQuestionCodec();
const choice: DecisionQuestion = {
  kind: 'choice',
  id: 'next',
  prompt: 'Next?',
  options: [
    { id: 'a', description: 'First' },
    { id: 'b', description: 'Second' },
  ],
};
const noul: DecisionQuestion = { kind: 'noul', id: 'done', prompt: 'Done?' };
const score: DecisionQuestion = {
  kind: 'score',
  id: 'risk',
  prompt: 'Risk?',
  legend: [
    { id: 'low', label: 'Low', value: 0 },
    { id: 'high', label: 'High', value: 1 },
  ],
};

describe('typed TypeSafe question codec', () => {
  test('round trips Choice and its offered candidate', () => {
    expect(codec.encode('state', choice, 'jev').questions.next).toEqual({
      type: 'choice',
      instructions: 'Next?',
      criteria: { a: 'First', b: 'Second' },
    });
    expect(
      codec.decode(
        {
          answers: {
            next: {
              type: 'choice',
              choice: 'b',
              confidence: 0.8,
              probabilities: { a: 0.2, b: 0.8 },
            },
          },
        },
        choice,
      ),
    ).toEqual({
      kind: 'choice',
      selectedId: 'b',
      confidence: 0.8,
      probabilities: { a: 0.2, b: 0.8 },
    });
  });
  test('round trips Noul probability', () => {
    expect(codec.encode('state', noul, 'jev').questions.done).toEqual({
      type: 'noul',
      instructions: 'Done?',
      criteria: { true: 'Yes', false: 'No' },
    });
    expect(codec.decode({ answers: { done: { type: 'noul', noul: 0.92 } } }, noul)).toEqual({ kind: 'noul', probabilityTrue: 0.92 });
  });
  test('round trips Score expected value', () => {
    expect(codec.encode('state', score, 'jev').questions.risk).toEqual({
      type: 'score',
      instructions: 'Risk?',
      criteria: ['Low', 'High'],
    });
    expect(
      codec.decode(
        {
          answers: {
            risk: {
              type: 'score',
              score: 0.7,
              confidence: 0.6,
              probabilities: { 0: 0.3, 1: 0.7 },
            },
          },
        },
        score,
      ),
    ).toEqual({
      kind: 'score',
      expected: 0.7,
      confidence: 0.6,
      probabilities: { 0: 0.3, 1: 0.7 },
    });
  });
  test('rejects unknown Choice option', () =>
    expect(() => codec.decode({ answers: { next: { type: 'choice', choice: 'c' } } }, choice)).toThrow('Choice answer was not offered'));
  test('rejects probability beyond unit interval', () =>
    expect(() => codec.decode({ answers: { done: { type: 'noul', noul: 1.1 } } }, noul)).toThrow('Invalid Noul probability'));
  test('rejects malformed Score distribution', () =>
    expect(() =>
      codec.decode(
        {
          answers: {
            risk: {
              type: 'score',
              score: 0.5,
              probabilities: { 0: -0.1, 1: 1.1 },
            },
          },
        },
        score,
      ),
    ).toThrow('Invalid decision probabilities'));
  test('rejects unsupported question kind', () =>
    expect(() =>
      codec.encode(
        'state',
        {
          kind: 'future',
          id: 'q',
          prompt: 'Q?',
        } as unknown as DecisionQuestion,
        'jev',
      ),
    ).toThrow('Unsupported question kind'));
  test('preserves abstention explicitly', () => expect(codec.decode({ answers: {} }, noul)).toEqual({ kind: 'abstain' }));
  test('rejects wrong answer kind', () =>
    expect(() => codec.decode({ answers: { done: { type: 'choice', choice: 'yes' } } }, noul)).toThrow('Unexpected decision answer kind'));
  test('routes a low-confidence Choice to the selected candidate instead of abstaining', () =>
    expect(
      codec.decode(
        {
          answers: { next: { type: 'choice', choice: 'a', confidence: 0.01 } },
        },
        choice,
      ),
    ).toEqual({
      kind: 'choice',
      selectedId: 'a',
      confidence: 0.01,
    }));
  test('routes probabilities-only Choice by the highest-probability offered candidate', () =>
    expect(
      codec.decode(
        {
          answers: {
            next: { type: 'choice', probabilities: { a: 0.3, b: 0.7 } },
          },
        },
        choice,
      ),
    ).toEqual({
      kind: 'choice',
      selectedId: 'b',
      probabilities: { a: 0.3, b: 0.7 },
    }));
  test('keeps an explicit Choice even when probabilities are partial or mismatched', () =>
    expect(
      codec.decode(
        {
          answers: {
            next: { type: 'choice', choice: 'a', probabilities: { a: 0.4 } },
          },
        },
        choice,
      ),
    ).toEqual({
      kind: 'choice',
      selectedId: 'a',
      probabilities: { a: 0.4 },
    }));
  test('abstains when a Choice omits both the selection and any usable probabilities', () =>
    expect(codec.decode({ answers: { next: { type: 'choice', confidence: 0.5 } } }, choice)).toEqual({ kind: 'abstain' }));

  // --- Phase 5: single-call group (encodeMany / decodeMany) ---
  test('encodeMany bundles mixed-type members into one questions map keyed by member id', () => {
    const request = codec.encodeMany('state', [choice, noul, score], 'jev');
    expect(Object.keys(request.questions).sort()).toEqual(['done', 'next', 'risk']);
    expect(request.questions.next).toEqual({
      type: 'choice',
      instructions: 'Next?',
      criteria: { a: 'First', b: 'Second' },
    });
    expect(request.questions.done).toEqual({
      type: 'noul',
      instructions: 'Done?',
      criteria: { true: 'Yes', false: 'No' },
    });
    expect(request.questions.risk).toEqual({
      type: 'score',
      instructions: 'Risk?',
      criteria: ['Low', 'High'],
    });
  });
  test('encodeMany rejects duplicate member ids', () =>
    expect(() => codec.encodeMany('state', [choice, { ...noul, id: 'next' }], 'jev')).toThrow('Duplicate group member id'));
  test('encodeMany rejects an empty member list', () => expect(() => codec.encodeMany('state', [], 'jev')).toThrow('Group requires at least one question'));
  test('decodeMany round-trips mixed-type members from a single response', () =>
    expect(
      codec.decodeMany(
        {
          answers: {
            next: {
              type: 'choice',
              choice: 'b',
              probabilities: { a: 0.1, b: 0.9 },
            },
            done: { type: 'noul', noul: 0.92 },
            risk: {
              type: 'score',
              score: 0.7,
              probabilities: { 0: 0.3, 1: 0.7 },
            },
          },
        },
        [choice, noul, score],
      ),
    ).toEqual({
      next: {
        kind: 'choice',
        selectedId: 'b',
        probabilities: { a: 0.1, b: 0.9 },
      },
      done: { kind: 'noul', probabilityTrue: 0.92 },
      risk: { kind: 'score', expected: 0.7, probabilities: { 0: 0.3, 1: 0.7 } },
    }));
  test('decodeMany treats a member absent from answers as abstain (only that member)', () =>
    expect(codec.decodeMany({ answers: { done: { type: 'noul', noul: 0.5 } } }, [choice, noul])).toEqual({
      next: { kind: 'abstain' },
      done: { kind: 'noul', probabilityTrue: 0.5 },
    }));
  test('decodeMany still throws on a malformed member answer of a present member', () =>
    expect(() => codec.decodeMany({ answers: { done: { type: 'noul', noul: 1.5 } } }, [noul])).toThrow('Invalid Noul probability'));
});
