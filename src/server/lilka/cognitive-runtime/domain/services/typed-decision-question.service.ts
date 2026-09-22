import type { DecisionProviderCapabilities } from '../contracts/decision-model.contract';
import type { DecisionAnswer, DecisionCandidate, DecisionQuestion, OrderedScoreLevel } from '../types/decision.types';

export type RuntimeDecisionNeed =
  | { need: 'selection'; id: string; instruction: string; candidates: DecisionCandidate[] }
  | { need: 'ranking'; id: string; instruction: string; levels: OrderedScoreLevel[] }
  | { need: 'proposition'; id: string; instruction: string; proposition: string; criteria?: { false: string; true: string } };

export type LowConfidenceAction = 'abstain' | 'fallback' | 'ask_user';

export type NormalizedRuntimeDecision = DecisionAnswer & {
  disposition: 'qualified' | LowConfidenceAction;
  qualification: { threshold: number; signal: number; source: 'confidence' | 'probability' };
};

export class TypedDecisionQuestionService {
  planBatch(needs: RuntimeDecisionNeed[], capabilities: DecisionProviderCapabilities): DecisionQuestion[] {
    if (needs.length > capabilities.maxBatchSize) throw new Error('decision_batch_size_unsupported');
    return needs.map((need) => {
      const question = this.plan(need);
      if (!capabilities.questionKinds.includes(question.kind)) {
        throw new Error(`decision_question_kind_unsupported:${question.id}:${question.kind}`);
      }
      return question;
    });
  }

  normalizeBatch(
    questions: DecisionQuestion[],
    answers: DecisionAnswer[],
    policy: { threshold: number; lowConfidenceAction: LowConfidenceAction },
  ): NormalizedRuntimeDecision[] {
    if (!Number.isFinite(policy.threshold) || policy.threshold < 0 || policy.threshold > 1) throw new Error('decision_threshold_invalid');
    const byId = new Map<string, DecisionAnswer>();
    for (const answer of answers) {
      if (byId.has(answer.questionId)) throw new Error(`decision_answer_duplicate:${answer.questionId}`);
      byId.set(answer.questionId, answer);
    }
    const questionIds = new Set(questions.map((question) => question.id));
    const extra = answers.find((answer) => !questionIds.has(answer.questionId));
    if (extra) throw new Error(`decision_answer_unknown:${extra.questionId}`);

    return questions.map((question) => {
      const answer = byId.get(question.id);
      if (!answer) throw new Error(`decision_answer_missing:${question.id}`);
      if (answer.kind !== question.kind) throw new Error(`decision_answer_kind_mismatch:${question.id}:${question.kind}:${answer.kind}`);
      this.validate(question, answer);
      const qualification = this.qualification(answer);
      return {
        ...answer,
        disposition: qualification.signal >= policy.threshold ? 'qualified' : policy.lowConfidenceAction,
        qualification: { threshold: policy.threshold, ...qualification },
      } as NormalizedRuntimeDecision;
    });
  }

  private plan(need: RuntimeDecisionNeed): DecisionQuestion {
    switch (need.need) {
      case 'selection':
        return { id: need.id, instruction: need.instruction, kind: 'choice', options: need.candidates };
      case 'ranking':
        return { id: need.id, instruction: need.instruction, kind: 'score', levels: need.levels };
      case 'proposition':
        return {
          id: need.id,
          instruction: need.instruction,
          kind: 'noul',
          proposition: need.proposition,
          ...(need.criteria ? { criteria: need.criteria } : {}),
        };
    }
  }

  private validate(question: DecisionQuestion, answer: DecisionAnswer): void {
    if (question.kind === 'choice') {
      this.validateChoice(question, answer as Extract<DecisionAnswer, { kind: 'choice' }>);
      return;
    }
    if (question.kind === 'score') {
      this.validateScore(question, answer as Extract<DecisionAnswer, { kind: 'score' }>);
      return;
    }
    this.validateNoul(question, answer as Extract<DecisionAnswer, { kind: 'noul' }>);
  }

  private validateNoul(question: Extract<DecisionQuestion, { kind: 'noul' }>, answer: Extract<DecisionAnswer, { kind: 'noul' }>): void {
    if (!Number.isFinite(answer.probabilityTrue) || answer.probabilityTrue < 0 || answer.probabilityTrue > 1)
      throw new Error(`decision_noul_probability_invalid:${question.id}`);
  }

  private validateChoice(question: Extract<DecisionQuestion, { kind: 'choice' }>, answer: Extract<DecisionAnswer, { kind: 'choice' }>): void {
    if (!question.options.some((candidate) => candidate.id === answer.selectedId))
      throw new Error(`decision_choice_unknown:${question.id}:${answer.selectedId}`);
    this.validateDistribution(
      question.id,
      answer.probabilities,
      question.options.map((candidate) => candidate.id),
    );
  }

  private validateScore(question: Extract<DecisionQuestion, { kind: 'score' }>, answer: Extract<DecisionAnswer, { kind: 'score' }>): void {
    const expectedLegend = question.levels.map(({ id, value }) => ({ id, value }));
    const actualLegend = answer.legend.map(({ id, value }) => ({ id, value }));
    if (JSON.stringify(actualLegend) !== JSON.stringify(expectedLegend)) throw new Error(`decision_score_legend_mismatch:${question.id}`);
    this.validateDistribution(
      question.id,
      answer.probabilities,
      question.levels.map((level) => level.id),
    );
    const values = question.levels.map((level) => level.value);
    if (!Number.isFinite(answer.expected) || answer.expected < Math.min(...values) || answer.expected > Math.max(...values))
      throw new Error(`decision_score_expected_out_of_bounds:${question.id}`);
  }

  private validateDistribution(questionId: string, distribution: Record<string, number>, expectedIds: string[]): void {
    if (Object.keys(distribution).toSorted().join('\0') !== expectedIds.toSorted().join('\0')) {
      throw new Error(`decision_distribution_candidates_mismatch:${questionId}`);
    }
    const values = Object.values(distribution);
    if (values.some((value) => !Number.isFinite(value) || value < 0 || value > 1)) {
      throw new Error(`decision_distribution_probability_invalid:${questionId}`);
    }
    const total = values.reduce((sum, value) => sum + value, 0);
    if (Math.abs(total - 1) > 0.001) throw new Error(`decision_distribution_sum_invalid:${questionId}`);
  }

  private qualification(answer: DecisionAnswer): { signal: number; source: 'confidence' | 'probability' } {
    if (answer.confidence !== undefined) {
      if (!Number.isFinite(answer.confidence) || answer.confidence < 0 || answer.confidence > 1) {
        throw new Error(`decision_confidence_invalid:${answer.questionId}`);
      }
      return { signal: answer.confidence, source: 'confidence' };
    }
    if (answer.kind === 'choice') return { signal: answer.probabilities[answer.selectedId] ?? 0, source: 'probability' };
    if (answer.kind === 'score') return { signal: Math.max(...Object.values(answer.probabilities)), source: 'probability' };
    return { signal: Math.max(answer.probabilityTrue, 1 - answer.probabilityTrue), source: 'probability' };
  }
}
