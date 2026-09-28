import type { DecisionAnswer, DecisionGraphAssembly, DecisionGraphCondition, DecisionGraphToolPlan } from '@/server/shared/types/decision-graph';

/**
 * The per-question answer map a decision produces in ONE provider call. A question absent
 * from the map (or an explicit `{ kind: 'error' }` / `{ kind: 'abstain' }`) simply fails
 * every condition tied to it — the evaluator never throws on missing or wrong-typed answers.
 */
export type DecisionAnswerMap = Record<string, DecisionAnswer | { kind: 'error' }>;

/**
 * Deterministic evaluation of a decision's `assembly` against the answer map ("verdict in
 * code"): pick the FIRST route whose `when` conditions ALL hold (precedence by declared
 * order), and keep every tool plan whose `when` all hold (a plan with no `when` always
 * runs). Nothing here calls the provider or executes a tool — it is a pure function so it
 * can be unit-tested exhaustively and reused by the runner.
 */
export type AssemblyEvaluation = {
  /** The winning route by precedence, or null when no route matched (or none declared). */
  route: { id: string } | null;
  /** The tool plans whose gates passed, in DECLARED order. */
  toolPlans: DecisionGraphToolPlan[];
};

/**
 * Evaluates ONE condition against the answer for its question. A condition holds only when
 * the answer is present, of the matching kind, and satisfies the threshold/level/option:
 * - `noulAtLeast`  → noul answer and `probabilityTrue >= threshold`.
 * - `scoreAtLeast` → score answer and `expected >= level`.
 * - `choiceIs`     → choice answer and `selectedId === optionId`.
 * - `confidenceAtLeast` → choice/score answer whose `confidence` is present and `>= threshold`
 *   (an absent confidence FAILS, so gating on confidence never silently passes).
 * An `error`/`abstain`/missing answer fails every condition.
 */
export function evaluateCondition(condition: DecisionGraphCondition, answers: DecisionAnswerMap): boolean {
  const answer = answers[condition.questionId];
  if (!answer) return false;
  if (condition.kind === 'noulAtLeast') return answer.kind === 'noul' && answer.probabilityTrue >= condition.threshold;
  if (condition.kind === 'scoreAtLeast') return answer.kind === 'score' && answer.expected >= condition.level;
  if (condition.kind === 'choiceIs') return answer.kind === 'choice' && answer.selectedId === condition.optionId;
  if (condition.kind === 'confidenceAtLeast')
    return (answer.kind === 'choice' || answer.kind === 'score') && answer.confidence !== undefined && answer.confidence >= condition.threshold;
  return false;
}

/** A `when` list is an AND of its conditions; an empty/absent list is vacuously true. */
export function conditionsHold(conditions: DecisionGraphCondition[] | undefined, answers: DecisionAnswerMap): boolean {
  if (!conditions || conditions.length === 0) return true;
  return conditions.every((condition) => evaluateCondition(condition, answers));
}

/**
 * Runs the full assembly against the answers: the first matching route wins (precedence by
 * declared order), and every gated tool plan whose `when` holds is kept in declared order.
 */
export function evaluateAssembly(assembly: DecisionGraphAssembly | undefined, answers: DecisionAnswerMap): AssemblyEvaluation {
  if (!assembly) return { route: null, toolPlans: [] };
  const route = assembly.routes?.find((candidate) => conditionsHold(candidate.when, answers)) ?? null;
  const toolPlans = (assembly.toolPlans ?? []).filter((plan) => conditionsHold(plan.when, answers));
  return { route: route ? { id: route.id } : null, toolPlans };
}
