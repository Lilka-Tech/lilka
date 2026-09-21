import { describe, expect, test } from 'bun:test';
import type { DecisionAnswer, DecisionQuestion } from '@/server/lilka/cognitive-runtime/domain/types/decision.types';

function questionKind(question: DecisionQuestion): string {
  switch (question.kind) {
    case 'choice':
      return question.options[0]?.id ?? 'none';
    case 'score':
      return String(question.levels[0]?.value);
    case 'noul':
      return question.proposition;
    default: {
      const exhaustive: never = question;
      return exhaustive;
    }
  }
}

describe('typed decision contracts', () => {
  test('preserves the existing choice question shape', () => {
    const question: DecisionQuestion = {
      id: 'route',
      instruction: 'Choose a route',
      kind: 'choice',
      options: [{ id: 'tool', label: 'Use tool', kind: 'tool' }],
    };

    expect(questionKind(question)).toBe('tool');
  });

  test('represents an ordered score independently from confidence', () => {
    const answer: DecisionAnswer = {
      questionId: 'relevance',
      kind: 'score',
      expected: 1.75,
      legend: [
        { id: 'low', label: 'Low', value: 1 },
        { id: 'high', label: 'High', value: 2 },
      ],
      probabilities: { low: 0.25, high: 0.75 },
      confidence: 0.9,
    };

    expect(answer.expected).toBe(1.75);
    expect(answer.probabilities).toEqual({ low: 0.25, high: 0.75 });
    expect(answer.confidence).toBe(0.9);
  });

  test('represents noul as probability true with optional criteria', () => {
    const question: DecisionQuestion = {
      id: 'safe',
      instruction: 'Evaluate safety',
      kind: 'noul',
      proposition: 'The action is safe',
      criteria: { false: 'unsafe', true: 'safe' },
    };
    const answer: DecisionAnswer = { questionId: question.id, kind: 'noul', probabilityTrue: 0.82, confidence: 0.71 };

    expect(questionKind(question)).toBe('The action is safe');
    expect(answer.probabilityTrue).toBe(0.82);
    expect(answer.confidence).toBe(0.71);
  });
});
