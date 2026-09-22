import { createHash } from 'node:crypto';
import type { ConversationProcessingPolicy, ProcessingEvaluation } from '@/server/shared/types/conversation-processing';

export type ProcessingQuestion = {
  id: string;
  instruction: string;
  kind: 'choice';
  options: Array<{ id: string; label: string; kind: string }>;
};

export type ProcessingDecision = {
  selections: Array<{ questionId: string; candidateId: string; probability?: number }>;
  durationMs?: number;
};

export const processingHash = (value: unknown): string => createHash('sha256').update(JSON.stringify(value)).digest('hex');
export function processingQuestions(policy: ConversationProcessingPolicy): ProcessingQuestion[] {
  const question = (id: string, instruction: string): ProcessingQuestion => ({
    id,
    instruction,
    kind: 'choice',
    options: [
      {
        id: 'yes',
        label: 'Supported by the focal evidence in context',
        kind: 'evaluation',
      },
      {
        id: 'no',
        label: 'Not supported or contradicted by the evidence',
        kind: 'evaluation',
      },
      {
        id: 'insufficient',
        label: 'Insufficient or ambiguous evidence; abstain',
        kind: 'evaluation',
      },
    ],
  });
  return [
    ...policy.evaluations.map((evaluation) => question(`evaluation_${evaluation.id}`, evaluation.instruction)),
    ...policy.subjects.map((subject) =>
      question(
        `subject_${subject.id}`,
        `Independently assess whether the focal event contains relevant information about ${subject.label}: ${subject.description}. Mention alone is not relevance. Multiple subjects can independently be relevant. Never infer presence from another subject's probability.`,
      ),
    ),
    ...policy.routes
      .filter((route) => route.enabled && route.destination !== 'catalog')
      .flatMap((route) =>
        policy.subjects
          .filter((subject) => !route.subjectIds.length || route.subjectIds.includes(subject.id))
          .map((subject) =>
            question(
              `route_${route.id}_subject_${subject.id}`,
              `Independently assess this consequence for this subject only: ${route.label} (${route.destination}) concerning ${subject.label}: ${subject.description}. Require all of: ${route.requireAll.map((id) => policy.evaluations.find((evaluation) => evaluation.id === id)?.instruction).join(' ')}. ${route.requireAny.length ? `Also require at least one of: ${route.requireAny.map((id) => policy.evaluations.find((evaluation) => evaluation.id === id)?.instruction).join(' ')}` : ''}. Evidence for another subject cannot satisfy these criteria. Subject mention or transient relevance alone does not support a durable consequence. Select insufficient when the consequence cannot be attributed to this subject.`,
            ),
          ),
      ),
  ];
}

export function processingEvaluations(policy: ConversationProcessingPolicy, result: ProcessingDecision) {
  const questions = processingQuestions(policy);
  if (result.selections.length !== questions.length) throw new Error('Invalid decision: every independent question needs exactly one answer');
  const seen = new Set<string>();
  const values = result.selections.map((selection): ProcessingEvaluation & { questionId: string } => {
    const question = questions.find((item) => item.id === selection.questionId);
    if (!question || seen.has(question.id) || !['yes', 'no', 'insufficient'].includes(selection.candidateId))
      throw new Error('Invalid decision candidate or duplicate answer');
    seen.add(question.id);
    if (selection.probability !== undefined && (!Number.isFinite(selection.probability) || selection.probability < 0 || selection.probability > 1))
      throw new Error('Invalid selected-label probability');
    const evaluation = policy.evaluations.find((item) => `evaluation_${item.id}` === question.id);
    const route = policy.routes.find((route) => policy.subjects.some((subject) => question.id === `route_${route.id}_subject_${subject.id}`));
    const routeThresholds = route
      ? policy.evaluations
          .filter((item) => [...route.requireAll, ...route.requireAny].includes(item.id))
          .flatMap((item) => (item.minProbability == null ? [] : [item.minProbability]))
      : [];
    const minProbability = evaluation?.minProbability ?? (routeThresholds.length ? Math.max(...routeThresholds) : null);
    const belowThreshold = minProbability != null && (selection.probability === undefined || selection.probability < minProbability);
    return {
      questionId: question.id,
      id:
        evaluation?.id ??
        (question.id.startsWith('route_')
          ? policy.subjects.find((subject) => question.id === `route_${route?.id}_subject_${subject.id}`)!.id
          : question.id.slice('subject_'.length)),
      outcome: belowThreshold ? 'insufficient' : (selection.candidateId as ProcessingEvaluation['outcome']),
      ...(selection.probability !== undefined ? { probability: selection.probability } : {}),
    };
  });
  return {
    evaluations: values.filter((value) => value.questionId.startsWith('evaluation_')).map(({ questionId: _id, ...value }) => value),
    subjects: values.filter((value) => value.questionId.startsWith('subject_')).map(({ questionId: _id, ...value }) => value),
    routeSubjects: Object.fromEntries(
      policy.routes.map((route) => [
        route.id,
        values.filter((value) => value.questionId.startsWith(`route_${route.id}_subject_`)).map(({ questionId: _id, ...value }) => value),
      ]),
    ),
  };
}

export function processingRouteEligibility(
  route: ConversationProcessingPolicy['routes'][number],
  evaluations: ProcessingEvaluation[],
): 'eligible' | 'no_action' | 'abstained' {
  if (!route.enabled) return 'no_action';
  const byId = new Map(evaluations.map((value) => [value.id, value.outcome]));
  if (route.requireAll.some((id) => byId.get(id) === 'no')) return 'no_action';
  if (route.requireAny.length && route.requireAny.every((id) => byId.get(id) === 'no')) return 'no_action';
  if (route.requireAll.some((id) => byId.get(id) !== 'yes') || (route.requireAny.length && !route.requireAny.some((id) => byId.get(id) === 'yes')))
    return 'abstained';
  return 'eligible';
}

/** Credential-shaped strings are not copied into engine context or processing traces. */
export function processingEvidenceText(value: string): string {
  return value
    .replace(/\bBearer\s+[A-Za-z0-9._~+/-]+/gi, 'Bearer [redacted]')
    .replace(/\b(?:sk-|ghp_|github_pat_)[A-Za-z0-9_-]{12,}/g, '[redacted credential]')
    .replace(/((?:api[_ -]?key|password|secret|token)\s*[:=]\s*["']?)[^\s"',}]{8,}/gi, '$1[redacted]');
}
