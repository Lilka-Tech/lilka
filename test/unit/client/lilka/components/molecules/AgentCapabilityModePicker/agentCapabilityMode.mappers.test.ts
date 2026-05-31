import { describe, expect, it } from 'bun:test';
import {
  AGENT_CAPABILITY_MODE_OPTIONS,
  findAgentCapabilityModeOption,
  resolveAgentCapabilityMode,
} from '@/client/lilka/components/molecules/AgentCapabilityModePicker/agentCapabilityMode.mappers';
import { AgentCapabilityMode } from '@/server/shared/enums/agents/agent-capability-mode.enum';

describe('agentCapabilityMode.mappers', () => {
  it('exposes direct and discovery options with Portuguese labels', () => {
    expect(AGENT_CAPABILITY_MODE_OPTIONS.map((option) => option.value)).toEqual([AgentCapabilityMode.DIRECT, AgentCapabilityMode.DISCOVERY]);
    expect(findAgentCapabilityModeOption(AgentCapabilityMode.DISCOVERY).label).toBe('Discovery');
  });

  it('defaults unknown values to direct', () => {
    expect(resolveAgentCapabilityMode(undefined)).toBe(AgentCapabilityMode.DIRECT);
    expect(resolveAgentCapabilityMode('unexpected')).toBe(AgentCapabilityMode.DIRECT);
    expect(resolveAgentCapabilityMode(AgentCapabilityMode.DISCOVERY)).toBe(AgentCapabilityMode.DISCOVERY);
  });

  it('falls back to direct when option lookup misses', () => {
    expect(findAgentCapabilityModeOption('unexpected' as AgentCapabilityMode).value).toBe(AgentCapabilityMode.DIRECT);
  });
});
