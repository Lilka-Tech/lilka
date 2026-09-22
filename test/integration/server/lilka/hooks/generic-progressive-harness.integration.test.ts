import { describe, expect, it } from 'bun:test';
import { AgentHarnessCapabilityError, validateAgentHarnessCapabilities } from '@/server/lilka/messages/outbound/adapters/agent-harness-capabilities';
import { AgentCapabilityMode } from '@/server/shared/enums/agents/agent-capability-mode.enum';

const direct = {
  tool: AgentCapabilityMode.DIRECT,
  skill: AgentCapabilityMode.DIRECT,
  mcp: AgentCapabilityMode.DIRECT,
};
const progressive = {
  tool: AgentCapabilityMode.DISCOVERY,
  skill: AgentCapabilityMode.DISCOVERY,
  mcp: AgentCapabilityMode.DISCOVERY,
};

const compatible = (engineKind: 'traditional' | 'fast-local' | 'acp' | 'other') => ({
  engineKind,
  supportsTools: true,
  supportsStructuredToolResults: true,
});

describe('generic progressive Agent harness', () => {
  for (const engineKind of ['traditional', 'fast-local', 'acp', 'other'] as const) {
    it(`preserves direct capability modes for a compatible ${engineKind} Engine`, () => {
      expect(
        validateAgentHarnessCapabilities({
          capabilities: compatible(engineKind),
          modes: direct,
          hasAuthorizedCapabilities: true,
        }),
      ).toEqual(direct);
    });

    it(`preserves progressive capability modes for a compatible ${engineKind} Engine`, () => {
      expect(
        validateAgentHarnessCapabilities({
          capabilities: compatible(engineKind),
          modes: progressive,
          hasAuthorizedCapabilities: true,
        }),
      ).toEqual(progressive);
    });
  }

  it('fails explicitly when the selected Engine cannot call tools', () => {
    expect(() =>
      validateAgentHarnessCapabilities({
        capabilities: { ...compatible('fast-local'), supportsTools: false },
        modes: progressive,
        hasAuthorizedCapabilities: true,
      }),
    ).toThrow(new AgentHarnessCapabilityError('ENGINE_TOOL_CAPABILITY_REQUIRED'));
  });

  it('fails explicitly when the selected Engine cannot return structured tool results', () => {
    expect(() =>
      validateAgentHarnessCapabilities({
        capabilities: {
          ...compatible('traditional'),
          supportsStructuredToolResults: false,
        },
        modes: direct,
        hasAuthorizedCapabilities: true,
      }),
    ).toThrow(new AgentHarnessCapabilityError('ENGINE_STRUCTURED_TOOL_RESULT_REQUIRED'));
  });

  it('does not require Tool capabilities when the Agent has no authorized capability surface', () => {
    expect(
      validateAgentHarnessCapabilities({
        capabilities: {
          engineKind: 'fast-local',
          supportsTools: false,
          supportsStructuredToolResults: false,
        },
        modes: progressive,
        hasAuthorizedCapabilities: false,
      }),
    ).toEqual(progressive);
  });

  it('keeps the same Agent modes when legacy callers have not supplied Engine metadata', () => {
    expect(
      validateAgentHarnessCapabilities({
        modes: progressive,
        hasAuthorizedCapabilities: true,
      }),
    ).toEqual(progressive);
  });
});
