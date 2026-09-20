import { describe, expect, it } from 'bun:test';
import {
  processingEvaluations,
  processingEvidenceText,
  processingQuestions,
  processingRouteEligibility,
} from '@/server/lilka/agencies/domain/conversation-processing';
import type { DecisionResult } from '@/server/lilka/cognitive-runtime/domain/types/decision.types';
import { ConversationProcessingPolicySchema, conversationProcessingSeedPolicy } from '@/server/shared/types/conversation-processing';

const result = (policy: ReturnType<typeof conversationProcessingSeedPolicy>, choices: Record<string, string>, probability?: number): DecisionResult => ({
  domain: 'knowledge_gate',
  backend: 'test',
  durationMs: 1,
  selections: processingQuestions(policy).map((question) => ({
    questionId: question.id,
    candidateId: choices[question.id] ?? 'no',
    label: '',
    probability,
  })),
});

describe('COMP-09/10 independent event evaluations and consequences', () => {
  it('evaluates each subject independently and routes only evidence-backed durability', () => {
    const policy = conversationProcessingSeedPolicy();
    policy.subjects = [
      { id: 'alpha', label: 'Alpha', description: '' },
      { id: 'beta', label: 'Beta', description: '' },
    ];
    const observed = processingEvaluations(
      policy,
      result(policy, {
        evaluation_event: 'yes',
        evaluation_decision: 'yes',
        evaluation_durable: 'yes',
        subject_alpha: 'yes',
        subject_beta: 'no',
      }),
    );
    expect(observed.subjects).toEqual([
      { id: 'alpha', outcome: 'yes' },
      { id: 'beta', outcome: 'no' },
    ]);
    expect(policy.routes.filter((route) => processingRouteEligibility(route, observed.evaluations) === 'eligible').map((route) => route.id)).toEqual([
      'catalog',
      'memory',
    ]);
    expect(
      processingQuestions(policy)
        .filter((question) => question.id.startsWith('subject_'))
        .map((question) => question.options.map((option) => option.id)),
    ).toEqual([
      ['yes', 'no', 'insufficient'],
      ['yes', 'no', 'insufficient'],
    ]);
  });
  it('one shared event produces catalog, memory and instruction routes without duplicating by subject', () => {
    const policy = conversationProcessingSeedPolicy();
    policy.subjects = [
      { id: 'a', label: 'Project A', description: '' },
      { id: 'b', label: 'Project B', description: '' },
    ];
    const observed = processingEvaluations(
      policy,
      result(policy, {
        evaluation_event: 'yes',
        evaluation_decision: 'yes',
        evaluation_durable: 'yes',
        evaluation_complaint: 'yes',
        evaluation_instruction: 'yes',
        subject_a: 'yes',
        subject_b: 'yes',
      }),
    );
    expect(observed.subjects.filter((subject) => subject.outcome === 'yes')).toHaveLength(2);
    expect(policy.routes.filter((route) => processingRouteEligibility(route, observed.evaluations) === 'eligible').map((route) => route.id)).toEqual([
      'catalog',
      'memory',
      'instruction',
    ]);
  });
  it('brainstorm and a contextual complaint are cataloged without inventing durable authorization', () => {
    const policy = conversationProcessingSeedPolicy();
    const observed = processingEvaluations(
      policy,
      result(policy, {
        evaluation_event: 'yes',
        evaluation_hypothesis: 'yes',
        evaluation_complaint: 'yes',
      }),
    );
    expect(policy.routes.map((route) => [route.id, processingRouteEligibility(route, observed.evaluations)])).toEqual([
      ['catalog', 'eligible'],
      ['memory', 'no_action'],
      ['knowledge', 'no_action'],
      ['instruction', 'no_action'],
    ]);
  });
  it('a low selected-label probability abstains without treating confidence as probability', () => {
    const policy = conversationProcessingSeedPolicy();
    policy.evaluations.find((item) => item.id === 'durable')!.minProbability = 0.8;
    const raw = result(policy, { evaluation_event: 'yes', evaluation_durable: 'yes' }, 0.55);
    raw.confidence = 0.99;
    const observed = processingEvaluations(policy, raw);
    expect(observed.evaluations.find((item) => item.id === 'durable')).toEqual({
      id: 'durable',
      outcome: 'insufficient',
      probability: 0.55,
    });
    expect(processingRouteEligibility(policy.routes[1]!, observed.evaluations)).toBe('abstained');
  });
  it('scoped consequences inherit the strictest threshold of their referenced evaluations', () => {
    const policy = conversationProcessingSeedPolicy();
    policy.subjects = [{ id: 'alpha', label: 'Alpha', description: '' }];
    policy.evaluations.find((item) => item.id === 'durable')!.minProbability = 0.8;
    const raw = result(
      policy,
      {
        evaluation_event: 'yes',
        evaluation_durable: 'yes',
        subject_alpha: 'yes',
        route_memory_subject_alpha: 'yes',
      },
      0.95,
    );
    raw.selections.find((item) => item.questionId === 'route_memory_subject_alpha')!.probability = 0.55;
    const observed = processingEvaluations(policy, raw);
    expect(observed.evaluations.find((item) => item.id === 'durable')!.outcome).toBe('yes');
    expect(observed.routeSubjects.memory![0]).toEqual({
      id: 'alpha',
      outcome: 'insufficient',
      probability: 0.55,
    });
  });
  it('missing probability cannot satisfy a configured threshold and malformed choices fail closed', () => {
    const policy = conversationProcessingSeedPolicy();
    policy.evaluations[0]!.minProbability = 0.7;
    const observed = processingEvaluations(policy, result(policy, { evaluation_event: 'yes' }));
    expect(observed.evaluations[0]!.outcome).toBe('insufficient');
    const invalid = result(policy, {});
    invalid.selections[0]!.candidateId = 'execute_admin';
    expect(() => processingEvaluations(policy, invalid)).toThrow('Invalid decision');
    const duplicate = result(policy, {});
    duplicate.selections[1]!.questionId = duplicate.selections[0]!.questionId;
    expect(() => processingEvaluations(policy, duplicate)).toThrow('Invalid decision');
  });
  it('seed starts inactive, durable routes require review and undefined routing criteria cannot be saved', () => {
    const policy = conversationProcessingSeedPolicy();
    expect(policy.enabled).toBe(false);
    expect(policy.routes.filter((route) => route.destination !== 'catalog').every((route) => route.policy === 'review')).toBe(true);
    policy.routes[0]!.requireAll = ['injected_permission'];
    expect(ConversationProcessingPolicySchema.safeParse(policy).success).toBe(false);
  });
  it('redacts credential-shaped values before context or handoff persistence', () => {
    expect(processingEvidenceText('token=123456789abc Bearer xyzabc123456789 sk-abcdefghijklmnop')).toBe(
      'token=[redacted] Bearer [redacted] [redacted credential]',
    );
  });
});
