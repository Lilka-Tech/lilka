import { t as uiText } from '@/client/lilka/i18n';
import { AgentCapabilityMode } from '@/server/shared/enums/agents/agent-capability-mode.enum';

export type AgentCapabilityModeOption = {
  value: AgentCapabilityMode;
  label: string;
  help: string;
};

export const AGENT_CAPABILITY_MODE_OPTIONS: AgentCapabilityModeOption[] = [
  {
    value: AgentCapabilityMode.DIRECT,
    label: uiText('components.direct.ed31c7'),
    help: uiText('components.exposes.all.permitted.capabilities.to.the.llm.with.their.a8e70f'),
  },
  {
    value: AgentCapabilityMode.DISCOVERY,
    label: 'Discovery',
    help: uiText('components.uses.meta.tools.search.tools.execute.tool.etc.to.d88035'),
  },
];

export function resolveAgentCapabilityMode(value: string | undefined | null): AgentCapabilityMode {
  return value === AgentCapabilityMode.DISCOVERY ? AgentCapabilityMode.DISCOVERY : AgentCapabilityMode.DIRECT;
}

export function findAgentCapabilityModeOption(value: AgentCapabilityMode): AgentCapabilityModeOption {
  return AGENT_CAPABILITY_MODE_OPTIONS.find((option) => option.value === value) ?? AGENT_CAPABILITY_MODE_OPTIONS[0];
}
