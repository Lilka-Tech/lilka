import { AgentCapabilityMode } from '@/server/shared/enums/agents/agent-capability-mode.enum';

export type AgentCapabilityModes = {
  toolUseMode?: AgentCapabilityMode | null;
  skillUseMode?: AgentCapabilityMode | null;
  mcpUseMode?: AgentCapabilityMode | null;
};

/** Lilka exposes authorized tools, skills and MCPs only through discovery proxies. */
export function resolveAgentCapabilityMode(_mode?: AgentCapabilityMode | null): AgentCapabilityMode {
  return AgentCapabilityMode.DISCOVERY;
}

export function normalizeAgentCapabilityModes<T extends AgentCapabilityModes>(data: T): T {
  return {
    ...data,
    toolUseMode: AgentCapabilityMode.DISCOVERY,
    skillUseMode: AgentCapabilityMode.DISCOVERY,
    mcpUseMode: AgentCapabilityMode.DISCOVERY,
  };
}

export function progressiveCapabilityModes(): Record<keyof AgentCapabilityModes, AgentCapabilityMode> {
  return {
    toolUseMode: AgentCapabilityMode.DISCOVERY,
    skillUseMode: AgentCapabilityMode.DISCOVERY,
    mcpUseMode: AgentCapabilityMode.DISCOVERY,
  };
}
