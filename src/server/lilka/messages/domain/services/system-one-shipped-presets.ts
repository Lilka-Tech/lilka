import type { DecisionGraphV1 } from '@/server/shared/types/decision-graph';

// Frozen historical defaults: migrate only exact snapshots, not similar user graphs.
export function createShippedInertPreset(): DecisionGraphV1 {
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
        prompt: 'Decide whether the request can be completed with the authorized capabilities.',
        enabled: true,
        order: 0,
        questions: [
          {
            id: 'can_complete',
            kind: 'choice',
            prompt: 'Can the request be completed now?',
            options: [
              { id: 'complete', description: 'Yes — deliver the answer to the user' },
              { id: 'block', description: 'No — stop because no authorized action makes progress' },
            ],
            sources: [],
          },
        ],
      },
      {
        id: 'completed',
        kind: 'terminal',
        result: 'completed',
        reason: 'Entregar a resposta ao usuário.',
      },
      {
        id: 'blocked',
        kind: 'terminal',
        result: 'blocked',
        reason: 'Não foi possível atender ao pedido com as capacidades disponíveis.',
      },
    ],
    edges: [
      {
        id: 'route_complete',
        from: 'decision',
        port: 'can_complete:complete',
        to: 'completed',
        priority: 0,
        enabled: true,
      },
      {
        id: 'route_block',
        from: 'decision',
        port: 'can_complete:block',
        to: 'blocked',
        priority: 1,
        enabled: true,
      },
      {
        id: 'decision_error',
        from: 'decision',
        port: 'error',
        to: 'blocked',
        priority: 2,
        enabled: true,
      },
      {
        id: 'decision_abstain',
        from: 'decision',
        port: 'abstain',
        to: 'blocked',
        priority: 3,
        enabled: true,
      },
    ],
    defaultResponses: [],
  };
}

export function createShippedConcretePreset(): DecisionGraphV1 {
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
        prompt: 'Choose the next step that best serves the user request.',
        enabled: true,
        order: 0,
        questions: [
          {
            id: 'next_action',
            kind: 'choice',
            prompt: 'Choose the next action that best serves the user request: run an authorized tool, deliver a prior result or ready-made answer, or stop.',
            options: [{ id: 'blocked', description: 'Stop because no authorized action can make progress' }],
            sources: ['authorized_tools', 'schema_arguments', 'default_responses', 'prior_results', 'prior_result_items'],
          },
        ],
        assembly: {
          toolPlans: [
            {
              id: 'act',
              toolRef: { kind: 'fromQuestion', questionId: 'next_action' },
              arguments: {},
              autoArguments: true,
            },
          ],
        },
      },
      {
        id: 'deliver_result',
        kind: 'terminal',
        result: 'completed',
        selectedCandidate: 'prior_result',
        reason: 'Entregar o resultado da Tool executada.',
      },
      {
        id: 'blocked',
        kind: 'terminal',
        result: 'blocked',
        reason: 'Não foi possível atender ao pedido com as capacidades disponíveis.',
      },
    ],
    edges: [
      { id: 'act_success', from: 'decision', port: 'plan:act:success', to: 'deliver_result', priority: 0, enabled: true },
      { id: 'act_error', from: 'decision', port: 'plan:act:error', to: 'decision', priority: 1, enabled: true },
      { id: 'decision_error', from: 'decision', port: 'error', to: 'blocked', priority: 2, enabled: true },
      { id: 'decision_abstain', from: 'decision', port: 'abstain', to: 'blocked', priority: 3, enabled: true },
    ],
    defaultResponses: [],
  };
}
