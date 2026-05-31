import { AgentCapabilityMode } from '@/server/shared/enums/agents/agent-capability-mode.enum';

export type AgentCapabilityModeOption = {
  value: AgentCapabilityMode;
  label: string;
  help: string;
};

export const AGENT_CAPABILITY_MODE_OPTIONS: AgentCapabilityModeOption[] = [
  {
    value: AgentCapabilityMode.DIRECT,
    label: 'Direto',
    help: 'Expõe todas as capabilities permitidas ao LLM com schema completo.',
  },
  {
    value: AgentCapabilityMode.DISCOVERY,
    label: 'Discovery',
    help: 'Usa meta-tools (search_tools, execute_tool, etc.) para descobrir e executar sob demanda.',
  },
];

export function resolveAgentCapabilityMode(value: string | undefined | null): AgentCapabilityMode {
  return value === AgentCapabilityMode.DISCOVERY ? AgentCapabilityMode.DISCOVERY : AgentCapabilityMode.DIRECT;
}

export function findAgentCapabilityModeOption(value: AgentCapabilityMode): AgentCapabilityModeOption {
  return AGENT_CAPABILITY_MODE_OPTIONS.find((option) => option.value === value) ?? AGENT_CAPABILITY_MODE_OPTIONS[0];
}
