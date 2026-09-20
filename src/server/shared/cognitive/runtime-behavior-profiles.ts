import type { AgentRuntimeBehaviorOverrides, AgentRuntimeProfileId } from '@/server/shared/types/agent-runtime-behavior';

export type MergeRuntimeSnapshotContext = {
  agentModelId?: string | null;
};

export function materializeRuntimeProfileOverrides(
  profileId: AgentRuntimeProfileId | null | undefined,
  context: MergeRuntimeSnapshotContext,
): AgentRuntimeBehaviorOverrides {
  if (!profileId || profileId === 'inherit' || profileId === 'custom') return {};

  switch (profileId) {
    case 'generative-assistant':
      return {
        'agent-controller': {
          enabled: true,
          prompts: {
            controllerMode: 'generative',
            executorKind: 'model',
            ...(context.agentModelId ? { modelId: context.agentModelId } : {}),
          },
        },
      };
    case 'jev-operator':
      return {
        'agent-controller': {
          enabled: true,
          prompts: {
            controllerMode: 'closed',
            decisionModelId: '@jev',
            closedEscalationMode: 'generation',
          },
        },
        'tool-routing': {
          enabled: true,
          prompts: {
            executorKind: 'decision',
            decisionModelId: '@jev',
          },
        },
        'generation-auxiliary': {
          enabled: true,
          prompts: {
            executorKind: 'model',
            ...(context.agentModelId ? { modelId: context.agentModelId } : {}),
          },
        },
      };
    case 'research-memory':
      return {
        'memory-context': {
          enabled: true,
          prompts: {
            retrieval: 'true',
            scopes: 'user,project',
            writeMode: 'tools',
          },
        },
        'knowledge-context': {
          enabled: true,
          prompts: {
            retrieval: 'true',
          },
        },
        'context-filter': {
          enabled: true,
          prompts: {},
        },
      };
    case 'minimal-executor':
      return {
        'memory-context': {
          enabled: true,
          prompts: {
            retrieval: 'false',
            writeMode: 'disabled',
          },
        },
        'subagent-delegation': {
          enabled: false,
          prompts: {},
        },
        'tool-routing': {
          enabled: true,
          prompts: {
            deniedToolNames: 'run_shell,delete_file',
          },
        },
      };
    default:
      return {};
  }
}
