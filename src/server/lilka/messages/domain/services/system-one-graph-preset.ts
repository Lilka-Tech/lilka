import type { DecisionGraphV1 } from '@/server/shared/types/decision-graph';

/** A saved starting point. The runner uses these routes as data and never restores removed edges. */
export function createSystemOneGraphPreset(): DecisionGraphV1 {
  return {
    version: 1,
    revision: 0,
    entryNodeId: 'next_action',
    maxSteps: 12,
    maxProviderCalls: 48,
    nodes: [
      {
        id: 'next_action',
        kind: 'choice',
        prompt: 'Choose the next action that best serves the user request.',
        enabled: true,
        order: 0,
        options: [
          {
            id: 'blocked',
            description: 'Stop because no authorized action can make progress',
          },
        ],
        sources: ['authorized_tools', 'default_responses', 'prior_results'],
      },
      {
        id: 'arguments',
        kind: 'choice',
        prompt: 'Choose schema-derived arguments for the selected Tool.',
        enabled: true,
        order: 1,
        options: [],
        sources: ['schema_arguments'],
      },
      {
        id: 'invoke_tool',
        kind: 'tool',
        toolId: 'selected',
        selectedCandidate: true,
        argumentSource: 'schema_choice',
      },
      {
        id: 'return_default',
        kind: 'terminal',
        result: 'completed',
        selectedCandidate: 'default_response',
      },
      {
        id: 'return_result',
        kind: 'terminal',
        result: 'completed',
        selectedCandidate: 'prior_result',
      },
      {
        id: 'blocked',
        kind: 'terminal',
        result: 'blocked',
        reason: 'Não foi possível atender ao pedido com as Tools disponíveis.',
      },
    ],
    edges: [
      {
        id: 'choose_tool',
        from: 'next_action',
        port: 'authorized_tools',
        to: 'arguments',
        priority: 0,
        enabled: true,
      },
      {
        id: 'choose_default',
        from: 'next_action',
        port: 'default_responses',
        to: 'return_default',
        priority: 1,
        enabled: true,
      },
      {
        id: 'choose_result',
        from: 'next_action',
        port: 'prior_results',
        to: 'return_result',
        priority: 2,
        enabled: true,
      },
      {
        id: 'choose_blocked',
        from: 'next_action',
        port: 'blocked',
        to: 'blocked',
        priority: 3,
        enabled: true,
      },
      {
        id: 'arguments_ready',
        from: 'arguments',
        port: 'selected',
        to: 'invoke_tool',
        priority: 0,
        enabled: true,
      },
      {
        id: 'repeat_after_tool',
        from: 'invoke_tool',
        port: 'success',
        to: 'next_action',
        priority: 0,
        enabled: true,
      },
      {
        id: 'repeat_after_error',
        from: 'invoke_tool',
        port: 'error',
        to: 'next_action',
        priority: 1,
        enabled: true,
      },
    ],
  };
}
