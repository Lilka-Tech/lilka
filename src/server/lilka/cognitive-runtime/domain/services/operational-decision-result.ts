import type { OperationalResultV1 } from '@/server/shared/types/operational-result';
import { choiceOptions, type ShadowDecisionRecord } from '../types/decision.types';

/** Describe accepted decisions and their source facts without authoring a natural-language answer. */
export function operationalDecisionConclusion(records: ShadowDecisionRecord[]): OperationalResultV1 | undefined {
  if (!records.length) return undefined;
  const last = records[records.length - 1];
  return {
    version: 1,
    engine: last.result.operationalResult?.engine ?? { kind: 'decision', provider: last.result.backend },
    durationMs: records.reduce((total, record) => total + record.result.durationMs, 0),
    outcomes: [
      { kind: 'observation', id: 'runtime-context', interpretation: { goal: last.state.goal, artifacts: last.state.artifacts ?? [] }, evidence: [] },
      ...records.flatMap(
        ({ result, space, state }) =>
          (result.operationalResult?.version === 1 ? result.operationalResult.outcomes : undefined) ??
          result.selections.map((selection) => {
            const question = space.questions.find((question) => question.id === selection.questionId);
            return {
              kind: 'decision' as const,
              id: `${state.stateVersion}:${selection.questionId}`,
              evaluation: result.domain,
              selectedCandidateId: selection.candidateId,
              candidates: question ? choiceOptions(question).map(({ id, label }) => ({ id, description: label })) : [],
              criteria: question?.instruction ?? '',
              measures: {
                ...(selection.probability !== undefined
                  ? { probability: { value: selection.probability, meaning: 'exclusive_candidate_probability' as const } }
                  : {}),
                ...(selection.confidence !== undefined ? { confidence: { value: selection.confidence, meaning: 'engine_reported_confidence' as const } } : {}),
              },
              evidence: [],
            };
          }),
      ),
      { kind: 'conclusion', id: 'runtime-conclusion', status: 'completed', result: { action: 'none', reason: 'decision_completed' } },
    ],
  };
}
