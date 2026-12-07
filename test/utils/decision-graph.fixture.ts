import type { DecisionGraphV1 } from '@/server/shared/types/decision-graph';

/** Minimal valid DecisionGraphV1 used by tests that need an embedded agent graph. */
export function emptyDecisionGraphFallback(): DecisionGraphV1 {
  return {
    version: 1,
    revision: 0,
    entryNodeId: 'decision',
    maxSteps: 12,
    maxProviderCalls: 48,
    nodes: [
      {
        id: 'decision',
        kind: 'decision',
        prompt: 'Decide the outcome for the request.',
        enabled: true,
        order: 0,
        questions: [
          {
            id: 'outcome',
            kind: 'choice',
            prompt: 'Can the request be completed?',
            options: [
              { id: 'completed', description: 'Complete' },
              { id: 'blocked', description: 'Blocked' },
            ],
            sources: [],
          },
        ],
      },
      { id: 'completed', kind: 'terminal', result: 'completed', reason: 'Done.' },
      { id: 'blocked', kind: 'terminal', result: 'blocked', reason: 'Blocked.' },
    ],
    edges: [
      { id: 'completed', from: 'decision', port: 'outcome:completed', to: 'completed', priority: 0, enabled: true },
      { id: 'blocked', from: 'decision', port: 'outcome:blocked', to: 'blocked', priority: 1, enabled: true },
      { id: 'decision_error', from: 'decision', port: 'error', to: 'blocked', priority: 2, enabled: true },
      { id: 'decision_abstain', from: 'decision', port: 'abstain', to: 'blocked', priority: 3, enabled: true },
    ],
    defaultResponses: [],
  };
}
