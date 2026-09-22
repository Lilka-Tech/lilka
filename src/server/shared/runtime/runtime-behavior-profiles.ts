import type { AgentRuntimeBehaviorOverrides, AgentRuntimeProfileId } from '@/server/shared/types/agent-runtime-behavior';

export function materializeRuntimeProfileOverrides(
  profileId: AgentRuntimeProfileId | null | undefined,
  context: { agentModelId?: string | null },
): AgentRuntimeBehaviorOverrides {
  if (!profileId || profileId === 'inherit' || profileId === 'custom') return {};
  if (profileId === 'generative-assistant')
    return {
      'agent-controller': {
        enabled: true,
        prompts: { controllerMode: 'generative', executorKind: 'model', ...(context.agentModelId ? { modelId: context.agentModelId } : {}) },
      },
    };
  if (profileId === 'research-memory')
    return {
      'memory-context': { enabled: true, prompts: { retrieval: 'true', scopes: 'user,project', writeMode: 'tools' } },
      'knowledge-context': { enabled: true, prompts: { retrieval: 'true' } },
      'context-filter': { enabled: true, prompts: {} },
    };
  if (profileId === 'minimal-executor')
    return {
      'memory-context': { enabled: true, prompts: { retrieval: 'false', writeMode: 'disabled' } },
      'subagent-delegation': { enabled: false, prompts: {} },
      'tool-routing': { enabled: true, prompts: { deniedToolNames: 'run_shell,delete_file' } },
    };
  return {};
}
