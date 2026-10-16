import type { HookCondition } from '@/server/shared/hooks';
import type { HookDecisionPrelude } from '@/server/shared/hooks/hook-decision-prelude.schema';
import { isDecisionMetadataPath } from '@/server/shared/hooks/hook-decision-prelude.schema';

export { isDecisionMetadataPath };

export function parseHookCondition(raw: string): HookCondition | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  return JSON.parse(trimmed) as HookCondition;
}

export function formatHookCondition(condition: HookCondition | null): string {
  if (!condition) return '';
  return JSON.stringify(condition, null, 2);
}

type DecisionField = 'probability' | 'choice' | 'score' | 'confidence';

export function decisionMetadataPath(questionId: string, field: DecisionField): string {
  return `decision.${questionId}.${field}`;
}

export function decisionPathsFromPrelude(prelude: HookDecisionPrelude | null | undefined): string[] {
  if (!prelude?.questions?.length) return [];
  const paths: string[] = [];
  for (const question of prelude.questions) {
    if (question.kind === 'noul') {
      paths.push(decisionMetadataPath(question.id, 'probability'));
    } else if (question.kind === 'choice') {
      paths.push(decisionMetadataPath(question.id, 'choice'));
    } else {
      paths.push(decisionMetadataPath(question.id, 'score'));
      paths.push(decisionMetadataPath(question.id, 'confidence'));
    }
  }
  return paths.filter(isDecisionMetadataPath);
}

export function addS1GateAnd(
  condition: HookCondition | null,
  questionId: string,
  field: DecisionField,
  operator: 'gte' | 'gt' | 'eq' | 'neq' | 'lte' | 'lt',
  value: number | string | boolean,
): HookCondition {
  const path = decisionMetadataPath(questionId, field);
  const gate: HookCondition =
    operator === 'eq' || operator === 'neq'
      ? { op: operator, path, value: value as string | number | boolean | null }
      : { op: operator, path, value: value as number };
  if (!condition) return { op: 'all', conditions: [gate] };
  if (condition.op === 'all') {
    return { op: 'all', conditions: [...condition.conditions, gate] };
  }
  return { op: 'all', conditions: [condition, gate] };
}

export function firstNoulQuestionId(prelude: HookDecisionPrelude | null | undefined): string | null {
  return prelude?.questions.find((question) => question.kind === 'noul')?.id ?? prelude?.questions[0]?.id ?? null;
}
