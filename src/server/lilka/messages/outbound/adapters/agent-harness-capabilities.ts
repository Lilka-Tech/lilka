import type { AgentCapabilityMode } from '@/server/shared/enums/agents/agent-capability-mode.enum';
import type { AgentHarnessEngineCapabilities } from '@/server/shared/types/agent-harness-engine-capabilities';

export interface AgentHarnessModes {
  readonly tool: AgentCapabilityMode;
  readonly skill: AgentCapabilityMode;
  readonly mcp: AgentCapabilityMode;
}

export class AgentHarnessCapabilityError extends Error {
  readonly code: 'ENGINE_TOOL_CAPABILITY_REQUIRED' | 'ENGINE_STRUCTURED_TOOL_RESULT_REQUIRED';

  constructor(code: AgentHarnessCapabilityError['code']) {
    super(code);
    this.name = 'AgentHarnessCapabilityError';
    this.code = code;
  }
}

export function validateAgentHarnessCapabilities(input: {
  capabilities?: AgentHarnessEngineCapabilities;
  modes: AgentHarnessModes;
  hasAuthorizedCapabilities: boolean;
}): AgentHarnessModes {
  if (!input.hasAuthorizedCapabilities || !input.capabilities) return input.modes;
  if (!input.capabilities.supportsTools) throw new AgentHarnessCapabilityError('ENGINE_TOOL_CAPABILITY_REQUIRED');
  if (!input.capabilities.supportsStructuredToolResults) throw new AgentHarnessCapabilityError('ENGINE_STRUCTURED_TOOL_RESULT_REQUIRED');
  return input.modes;
}
