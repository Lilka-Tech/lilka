import { describe, expect, test } from 'bun:test';
import { TypedDecisionQuestionService } from '@/server/lilka/cognitive-runtime/domain/services/typed-decision-question.service';
import type { DecisionProviderCapabilities } from '@/server/lilka/cognitive-runtime/domain/contracts/decision-model.contract';

const capabilities: DecisionProviderCapabilities = {
  protocolVersion: 'laya-v1',
  questionKinds: ['choice', 'score', 'noul'],
  maxBatchSize: 8,
  confidence: { supported: true, semantics: 'provider' },
  speculativeFanOut: true,
};

describe('TypedDecisionQuestionService', () => {
  const service = new TypedDecisionQuestionService();

  test('plans selection, ranking and proposition needs with their semantic question kinds', () => {
    const questions = service.planBatch(
      [
        { need: 'selection', id: 'route', instruction: 'Choose', candidates: [{ id: 'tool', label: 'Tool', kind: 'capability' }] },
        {
          need: 'ranking',
          id: 'relevance',
          instruction: 'Rank',
          levels: [
            { id: 'low', label: 'Low', value: 0 },
            { id: 'high', label: 'High', value: 1 },
          ],
        },
        { need: 'proposition', id: 'safe', instruction: 'Check', proposition: 'The effect is safe' },
      ],
      capabilities,
    );

    expect(questions.map((question) => question.kind)).toEqual(['choice', 'score', 'noul']);
    expect(questions[2]).toEqual({ id: 'safe', instruction: 'Check', kind: 'noul', proposition: 'The effect is safe' });
  });

  test('correlates normalized answers by question ID and kind regardless of response order', () => {
    const questions = service.planBatch(
      [
        { need: 'selection', id: 'route', instruction: 'Choose', candidates: [{ id: 'tool', label: 'Tool', kind: 'capability' }] },
        { need: 'proposition', id: 'safe', instruction: 'Check', proposition: 'Safe' },
      ],
      capabilities,
    );
    const normalized = service.normalizeBatch(
      questions,
      [
        { questionId: 'safe', kind: 'noul', probabilityTrue: 0.8, confidence: 0.9 },
        { questionId: 'route', kind: 'choice', selectedId: 'tool', probabilities: { tool: 1 }, confidence: 0.95 },
      ],
      { threshold: 0.7, lowConfidenceAction: 'abstain' },
    );

    expect(normalized.map((item) => [item.questionId, item.kind, item.disposition])).toEqual([
      ['route', 'choice', 'qualified'],
      ['safe', 'noul', 'qualified'],
    ]);
  });

  test('makes threshold, abstention, fallback and ask-user dispositions explicit', () => {
    const question = service.planBatch(
      [
        {
          need: 'selection',
          id: 'route',
          instruction: 'Choose',
          candidates: [
            { id: 'tool', label: 'Tool', kind: 'capability' },
            { id: 'other', label: 'Other', kind: 'capability' },
          ],
        },
      ],
      capabilities,
    );
    const answer = [
      { questionId: 'route', kind: 'choice' as const, selectedId: 'tool', probabilities: { tool: 0.55, other: 0.45 }, confidence: 0.55 },
    ];

    expect(service.normalizeBatch(question, answer, { threshold: 0.7, lowConfidenceAction: 'abstain' })[0]?.disposition).toBe('abstain');
    expect(service.normalizeBatch(question, answer, { threshold: 0.7, lowConfidenceAction: 'fallback' })[0]?.disposition).toBe('fallback');
    expect(service.normalizeBatch(question, answer, { threshold: 0.7, lowConfidenceAction: 'ask_user' })[0]?.disposition).toBe('ask_user');
  });

  test('normalizes ordered scores independently from confidence', () => {
    const questions = service.planBatch(
      [
        {
          need: 'ranking',
          id: 'rank',
          instruction: 'Rank',
          levels: [
            { id: 'low', label: 'Low', value: 0 },
            { id: 'high', label: 'High', value: 2 },
          ],
        },
      ],
      capabilities,
    );
    const result = service.normalizeBatch(
      questions,
      [
        {
          questionId: 'rank',
          kind: 'score',
          expected: 1.5,
          legend: [
            { id: 'low', label: 'Low', value: 0 },
            { id: 'high', label: 'High', value: 2 },
          ],
          probabilities: { low: 0.25, high: 0.75 },
          confidence: 0.8,
        },
      ],
      { threshold: 0.7, lowConfidenceAction: 'fallback' },
    );

    expect(result[0]).toMatchObject({ kind: 'score', expected: 1.5, disposition: 'qualified' });
    expect(result[0]?.qualification).toEqual({ threshold: 0.7, signal: 0.8, source: 'confidence' });
  });

  test('rejects unsupported planning and malformed batch answers before materialization', () => {
    expect(() =>
      service.planBatch(
        [{ need: 'ranking', id: 'rank', instruction: 'Rank', levels: [{ id: 'one', label: 'One', value: 1 }] }],
        { ...capabilities, questionKinds: ['choice'] },
      ),
    ).toThrow('decision_question_kind_unsupported:rank:score');

    const questions = service.planBatch(
      [{ need: 'selection', id: 'route', instruction: 'Choose', candidates: [{ id: 'tool', label: 'Tool', kind: 'capability' }] }],
      capabilities,
    );
    expect(() =>
      service.normalizeBatch(
        questions,
        [{ questionId: 'route', kind: 'choice', selectedId: 'invented', probabilities: { invented: 1 } }],
        { threshold: 0.5, lowConfidenceAction: 'abstain' },
      ),
    ).toThrow('decision_choice_unknown:route:invented');
    expect(() => service.normalizeBatch(questions, [], { threshold: 0.5, lowConfidenceAction: 'abstain' })).toThrow(
      'decision_answer_missing:route',
    );
    expect(() =>
      service.normalizeBatch(
        questions,
        [{ questionId: 'route', kind: 'noul', probabilityTrue: 0.8 }],
        { threshold: 0.5, lowConfidenceAction: 'abstain' },
      ),
    ).toThrow('decision_answer_kind_mismatch:route:choice:noul');

    const scoreQuestion = service.planBatch(
      [{ need: 'ranking', id: 'rank', instruction: 'Rank', levels: [{ id: 'one', label: 'One', value: 1 }] }],
      capabilities,
    );
    expect(() =>
      service.normalizeBatch(
        scoreQuestion,
        [
          {
            questionId: 'rank',
            kind: 'score',
            expected: 2,
            legend: [{ id: 'wrong', label: 'Wrong', value: 2 }],
            probabilities: { wrong: 1 },
          },
        ],
        { threshold: 0.5, lowConfidenceAction: 'abstain' },
      ),
    ).toThrow('decision_score_legend_mismatch:rank');

    const noulQuestion = service.planBatch(
      [{ need: 'proposition', id: 'safe', instruction: 'Check', proposition: 'Safe' }],
      capabilities,
    );
    expect(() =>
      service.normalizeBatch(
        noulQuestion,
        [{ questionId: 'safe', kind: 'noul', probabilityTrue: 1.1 }],
        { threshold: 0.5, lowConfidenceAction: 'abstain' },
      ),
    ).toThrow('decision_noul_probability_invalid:safe');
  });
});
