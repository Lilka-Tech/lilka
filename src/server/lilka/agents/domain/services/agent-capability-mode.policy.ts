import { AgentCapabilityMode } from '@/server/shared/enums/agents/agent-capability-mode.enum';

export type AgentCapabilityModes = {
  toolUseMode?: AgentCapabilityMode | null;
  skillUseMode?: AgentCapabilityMode | null;
  mcpUseMode?: AgentCapabilityMode | null;
};

/** Resolves the agent's tool discovery mode: `tool_names` (compact names array) or `progressive` (groups-only). */
export function resolveAgentToolUseMode(mode?: AgentCapabilityMode | string | null): AgentCapabilityMode {
  return mode === AgentCapabilityMode.TOOL_NAMES ? AgentCapabilityMode.TOOL_NAMES : AgentCapabilityMode.DISCOVERY;
}

/** Lilka exposes authorized skills and MCPs only through discovery proxies. */
export function resolveAgentCapabilityMode(_mode?: AgentCapabilityMode | null): AgentCapabilityMode {
  return AgentCapabilityMode.DISCOVERY;
}

export function normalizeAgentCapabilityModes<T extends AgentCapabilityModes>(data: T): T {
  const { toolUseMode, ...rest } = data;
  return {
    ...rest,
    ...(toolUseMode !== undefined ? { toolUseMode: resolveAgentToolUseMode(toolUseMode) } : {}),
    skillUseMode: AgentCapabilityMode.DISCOVERY,
    mcpUseMode: AgentCapabilityMode.DISCOVERY,
  } as T;
}

export function progressiveCapabilityModes(): Record<keyof AgentCapabilityModes, AgentCapabilityMode> {
  return {
    toolUseMode: AgentCapabilityMode.DISCOVERY,
    skillUseMode: AgentCapabilityMode.DISCOVERY,
    mcpUseMode: AgentCapabilityMode.DISCOVERY,
  };
}
