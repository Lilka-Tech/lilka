import type { DecisionAnswer } from '@/server/shared/types/decision-graph';
import type { HookDecisionMetadata } from '@/server/shared/hooks/hook-decision-prelude.schema';

export function decisionAnswersToHookMetadata(answers: Record<string, DecisionAnswer>): HookDecisionMetadata {
  const decision: HookDecisionMetadata = {};
  for (const [id, answer] of Object.entries(answers)) {
    if (answer.kind === 'abstain') continue;
    if (answer.kind === 'noul') {
      decision[id] = { probability: answer.probabilityTrue };
      continue;
    }
    if (answer.kind === 'choice') {
      decision[id] = {
        choice: answer.selectedId,
        ...(answer.confidence !== undefined ? { confidence: answer.confidence } : {}),
      };
      continue;
    }
    decision[id] = {
      score: answer.expected,
      ...(answer.confidence !== undefined ? { confidence: answer.confidence } : {}),
    };
  }
  return decision;
}
