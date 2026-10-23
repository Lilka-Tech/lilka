import { type AgentIoProfile, AgentIoProfileSchema } from './agent-io-profile.schema';
import { stableDigest } from './stable-digest';

export type PreflightDiagnosticCode =
  | 'IO_PROFILE_INVALID'
  | 'ENGINE_SEQUENCE_EMPTY'
  | 'HOOK_ENGINE_REFERENCE_UNAVAILABLE'
  | 'CONTRACT_MISSING'
  | 'CONTRACT_MISMATCH'
  | 'TOOL_NOT_GRANTED'
  | 'ENGINE_SOURCE_TOOLS_DENIED'
  | 'LEGACY_TEXT_PROFILE';

export type PreflightDiagnostic = {
  code: PreflightDiagnosticCode;
  severity: 'error' | 'warning';
  /** Field path in the agent/hook configuration; never carries secrets or raw causes. */
  path: string;
  /** Suggested user action. */
  action: string;
};

export type SpecializedAgentPreflightInput = {
  agent: {
    id: string;
    ioProfile?: unknown;
    /** Number of entries in the agent's own executionSequence. */
    engineCount: number;
    /** Entries of the executionSequence that reference a model/ACP provider that no longer exists. */
    unavailableEngineCount: number;
    /** Logical refs (ref/runtimeName/name) of tools granted to the agent. */
    grantedToolRefs: readonly string[];
  };
  consumer: {
    engineSource: 'agent' | 'conversation';
    /** Lifecycle operation of the consumer, e.g. `compression`. */
    operationKind?: string;
    /** Contract the consumer applies automatically (e.g. context-compression/v1). */
    expectedContract?: { id: string; version: number };
  };
};

export type SpecializedAgentPreflightResult = {
  ok: boolean;
  status: 'ready' | 'blocked';
  diagnostics: PreflightDiagnostic[];
  /** Digest of profile + engine source + tool grants; changes whenever readiness-relevant config changes. */
  digest: string;
};

export class SpecializedAgentPreflightError extends Error {
  constructor(readonly result: SpecializedAgentPreflightResult) {
    super(result.diagnostics.find((diagnostic) => diagnostic.severity === 'error')?.code ?? 'SPECIALIZED_AGENT_PREFLIGHT_FAILED');
    this.name = 'SpecializedAgentPreflightError';
  }
}

function profileRequiresTools(profile: AgentIoProfile): boolean {
  return profile.response?.source.kind === 'tool.result' || (profile.integrationRequirements ?? []).some((requirement) => requirement.kind === 'tool');
}

/**
 * Local-only (no network) readiness check for running an agent from a consumer such as a Hook.
 * Agents without an `ioProfile` keep the legacy behavior: only unavailable engine references block;
 * an empty sequence is reported as a warning for them and as an error for specialized agents.
 * Pending items never fall back silently to another provider or model.
 */
export function evaluateSpecializedAgentPreflight(input: SpecializedAgentPreflightInput): SpecializedAgentPreflightResult {
  const diagnostics: PreflightDiagnostic[] = [];
  const { agent, consumer } = input;
  const hasProfile = agent.ioProfile !== undefined && agent.ioProfile !== null;
  let profile: AgentIoProfile | undefined;
  if (hasProfile) {
    const parsed = AgentIoProfileSchema.safeParse(agent.ioProfile);
    if (parsed.success) profile = parsed.data;
    else
      diagnostics.push({
        code: 'IO_PROFILE_INVALID',
        severity: 'error',
        path: ['ioProfile', ...(parsed.error.issues[0]?.path ?? [])].map(String).join('.'),
        action: 'Fix the agent ioProfile so it matches a supported profile version.',
      });
  }

  if (consumer.engineSource === 'agent') {
    if (agent.unavailableEngineCount > 0) {
      diagnostics.push({
        code: 'HOOK_ENGINE_REFERENCE_UNAVAILABLE',
        severity: 'error',
        path: 'agent.executionSequence',
        action: 'Replace the removed model or ACP provider in the agent execution sequence.',
      });
    }
    if (agent.engineCount === 0 && (hasProfile || consumer.expectedContract || consumer.operationKind === 'compression')) {
      diagnostics.push({
        code: 'ENGINE_SEQUENCE_EMPTY',
        // Legacy agents (no ioProfile) keep running as before; the pending item is only reported.
        severity: hasProfile ? 'error' : 'warning',
        path: 'agent.executionSequence',
        action: 'Configure a model for this agent or switch the hook to borrow the conversation engine.',
      });
    }
  }

  if (profile) {
    if (consumer.expectedContract) {
      const declared = profile.outputContract;
      if (!declared) {
        diagnostics.push({
          code: 'CONTRACT_MISSING',
          severity: 'error',
          path: 'ioProfile.outputContract',
          action: `Declare the ${consumer.expectedContract.id}/v${consumer.expectedContract.version} output contract.`,
        });
      } else if (declared.id !== consumer.expectedContract.id || declared.version !== consumer.expectedContract.version) {
        diagnostics.push({
          code: 'CONTRACT_MISMATCH',
          severity: 'error',
          path: 'ioProfile.outputContract',
          action: `Use an agent that produces ${consumer.expectedContract.id}/v${consumer.expectedContract.version}.`,
        });
      }
    }

    if (profileRequiresTools(profile)) {
      const granted = new Set(agent.grantedToolRefs);
      const refs: Array<{ ref: string; path: string }> = [];
      if (profile.response?.source.kind === 'tool.result' && profile.response.source.toolRef) {
        refs.push({ ref: profile.response.source.toolRef, path: 'ioProfile.response.source.toolRef' });
      }
      (profile.integrationRequirements ?? []).forEach((requirement, index) => {
        if (requirement.kind === 'tool') refs.push({ ref: requirement.ref, path: `ioProfile.integrationRequirements.${index}.ref` });
      });
      for (const { ref, path } of refs) {
        if (!granted.has(ref)) {
          diagnostics.push({
            code: 'TOOL_NOT_GRANTED',
            severity: 'error',
            path,
            action: `Grant the "${ref}" tool to the agent or remove the requirement.`,
          });
        }
      }
      // A borrowed compression engine runs the child with native tools denied; do not weaken that restriction.
      if (consumer.engineSource === 'conversation' && consumer.operationKind === 'compression') {
        diagnostics.push({
          code: 'ENGINE_SOURCE_TOOLS_DENIED',
          severity: 'error',
          path: 'hook.action.engineSource',
          action: 'Use engineSource "agent" for agents that need tools; the borrowed conversation engine denies native tools.',
        });
      }
    }
  } else if (consumer.expectedContract) {
    diagnostics.push({
      code: 'LEGACY_TEXT_PROFILE',
      severity: 'warning',
      path: 'ioProfile',
      action: 'Agent has no ioProfile; its output is accepted under the legacy text contract.',
    });
  }

  const ok = !diagnostics.some((diagnostic) => diagnostic.severity === 'error');
  return {
    ok,
    status: ok ? 'ready' : 'blocked',
    diagnostics,
    digest: stableDigest({
      agentId: agent.id,
      ioProfile: profile ?? null,
      engineSource: consumer.engineSource,
      operationKind: consumer.operationKind ?? null,
      engineCount: agent.engineCount,
      tools: [...agent.grantedToolRefs].sort(),
    }),
  };
}

export function assertSpecializedAgentPreflight(input: SpecializedAgentPreflightInput): SpecializedAgentPreflightResult {
  const result = evaluateSpecializedAgentPreflight(input);
  if (!result.ok) throw new SpecializedAgentPreflightError(result);
  return result;
}
