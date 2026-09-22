import { createHash } from 'node:crypto';
import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import type { ToolParametersSchema } from '@/server/shared/types/tool-parameters-schema';
import type {
  DecisionDomain,
  KnowledgeChunkCandidate,
  MemoryScopeCandidate,
  RuntimeArtifactSummary,
  RuntimeConstraints,
  RuntimeObservationArtifact,
  RuntimeStateSnapshot,
  SubagentCandidate,
  WorkflowTransitionCandidate,
} from '../types/decision.types';
import { isDecisionOnly, permitsOpenExecution } from './execution-strategy';

export type RuntimeStateInput = {
  agent: AgentEntity;
  goal?: string;
  availableTools: Array<{ name: string; description: string; selectionPath?: 'delegation' }>;
  toolArgumentSchemas?: Record<string, ToolParametersSchema>;
  availableAgents?: SubagentCandidate[];
  memoryCandidates?: MemoryScopeCandidate[];
  knowledgeCandidates?: KnowledgeChunkCandidate[];
  workflowTransitions?: WorkflowTransitionCandidate[];
  constraints?: RuntimeConstraints;
  artifacts?: Array<RuntimeArtifactSummary | RuntimeObservationArtifact>;
  observations?: Array<{
    id: string;
    proposalId: string;
    capability: { kind: string; id: string };
    arguments: Record<string, unknown>;
    ok: boolean;
    value?: unknown;
    error?: string;
    evidence?: string[];
  }>;
  conversationId?: string;
  taskId?: string;
  stepId?: string;
  agencyId?: string;
  projectId?: string;
  modelCallId?: string;
  toolPermissionCount: number;
  sandboxFlags?: string[];
};

export class RuntimeStateBuilderService {
  build(input: RuntimeStateInput): RuntimeStateSnapshot {
    const projected = projectObservations(input.observations ?? []);
    const artifacts = [...(input.artifacts ?? []), ...projected.artifacts];
    const constraints = effectiveConstraints(input);
    const stateVersion = fingerprintState(input, constraints, artifacts, projected.reduction);

    return {
      stateVersion,
      goal: input.goal,
      conversationId: input.conversationId,
      taskId: input.taskId,
      stepId: input.stepId,
      agencyId: input.agencyId,
      projectId: input.projectId,
      agentId: input.agent.id,
      modelCallId: input.modelCallId,
      availableTools: input.availableTools,
      toolArgumentSchemas: input.toolArgumentSchemas,
      availableAgents: input.availableAgents,
      memoryCandidates: input.memoryCandidates,
      knowledgeCandidates: input.knowledgeCandidates,
      workflowTransitions: input.workflowTransitions,
      constraints,
      artifacts,
      artifactReduction: projected.reduction,
      permissions: {
        toolUseMode: input.agent.toolUseMode,
        toolPermissionCount: input.toolPermissionCount,
        sandboxFlags: input.sandboxFlags,
      },
    };
  }
}

function effectiveConstraints(input: RuntimeStateInput): RuntimeConstraints | undefined {
  if (input.agent.cognitivePolicy)
    return { ...input.constraints, allowSystem2: input.constraints?.allowSystem2 !== false && permitsOpenExecution(input.agent.cognitivePolicy) };
  return isDecisionOnly(input.agent) ? { ...input.constraints, allowSystem2: false } : input.constraints;
}

function fingerprintState(
  input: RuntimeStateInput,
  constraints: RuntimeConstraints | undefined,
  artifacts: RuntimeStateSnapshot['artifacts'],
  artifactReduction: RuntimeStateSnapshot['artifactReduction'],
): string {
  return createHash('sha256')
    .update(canonicalJson({ ...runtimeFingerprint(input), ...contextFingerprint(input), constraints: constraints ?? {}, artifacts, artifactReduction }))
    .digest('hex')
    .slice(0, 16);
}

function runtimeFingerprint(input: RuntimeStateInput): Record<string, unknown> {
  return {
    agentId: input.agent.id,
    goal: input.goal ?? '',
    tools: input.availableTools.toSorted((a, b) => a.name.localeCompare(b.name)),
    toolSchemas: input.toolArgumentSchemas ?? {},
    toolUseMode: input.agent.toolUseMode,
    skillUseMode: input.agent.skillUseMode,
    mcpUseMode: input.agent.mcpUseMode,
    agents: (input.availableAgents ?? []).toSorted((a, b) => a.agentId.localeCompare(b.agentId)),
    memory: (input.memoryCandidates ?? []).toSorted((a, b) => a.scope.localeCompare(b.scope)),
    knowledge: (input.knowledgeCandidates ?? []).toSorted((a, b) => a.chunkId.localeCompare(b.chunkId)),
    workflow: (input.workflowTransitions ?? []).toSorted((a, b) => `${a.kind}:${a.targetStepId ?? ''}`.localeCompare(`${b.kind}:${b.targetStepId ?? ''}`)),
  };
}

function contextFingerprint(input: RuntimeStateInput): Record<string, unknown> {
  return {
    projectId: input.projectId ?? '',
    conversationId: input.conversationId ?? '',
    taskId: input.taskId ?? '',
    stepId: input.stepId ?? '',
    agencyId: input.agencyId ?? '',
    modelCallId: input.modelCallId ?? '',
    toolPermissionCount: input.toolPermissionCount,
    sandboxFlags: (input.sandboxFlags ?? []).slice().sort(),
  };
}

/** Keep the authoritative fingerprint while limiting an engine to the resource family it selects. */
export function projectRuntimeDecisionState(state: RuntimeStateSnapshot, domain: DecisionDomain): RuntimeStateSnapshot {
  const { availableAgents, memoryCandidates, knowledgeCandidates, workflowTransitions, toolArgumentSchemas, artifacts, ...common } = state;
  return {
    ...common,
    availableTools: domain === 'tool_routing' || domain === 'tool_args_closed' ? state.availableTools : [],
    ...(domain === 'tool_args_closed' ? { toolArgumentSchemas } : {}),
    ...(domain === 'subagent_routing' ? { availableAgents } : {}),
    ...(domain === 'memory_routing' ? { memoryCandidates } : {}),
    ...(domain === 'knowledge_gate' ? { knowledgeCandidates } : {}),
    ...(domain === 'workflow_transition' ? { workflowTransitions } : {}),
    ...(domain === 'tool_routing'
      ? {
          artifacts: artifacts
            ?.filter((artifact) => artifact.kind === 'tool' || artifact.kind === 'tool-result' || artifact.kind === 'observation')
            .slice(-6)
            .map((artifact) => ({
              ...artifact,
              ...('summary' in artifact ? { summary: artifact.summary.slice(0, 2_000) } : {}),
            })),
        }
      : {}),
  };
}

const MAX_OBSERVATIONS = 8;
const MAX_OBSERVATION_BYTES = 2_000;

function projectObservations(observations: NonNullable<RuntimeStateInput['observations']>): {
  artifacts: RuntimeObservationArtifact[];
  reduction: RuntimeStateSnapshot['artifactReduction'];
} {
  const selected = observations.slice(-MAX_OBSERVATIONS);
  const artifacts = selected.map((observation): RuntimeObservationArtifact => {
    const payload = observation.ok ? observation.value : observation.error;
    const serialized = canonicalJson(payload);
    const originalBytes = Buffer.byteLength(serialized);
    const projected = originalBytes <= MAX_OBSERVATION_BYTES ? payload : { truncated: true, preview: serialized.slice(0, MAX_OBSERVATION_BYTES) };
    const projectedBytes = Buffer.byteLength(canonicalJson(projected));
    return {
      kind: 'observation',
      id: observation.id,
      source: { proposalId: observation.proposalId, capabilityKind: observation.capability.kind, capabilityId: observation.capability.id },
      arguments: structuredClone(observation.arguments),
      ok: observation.ok,
      ...(observation.ok ? { output: projected } : { error: String(projected) }),
      evidence: [...(observation.evidence ?? [])],
      reduction: { truncated: originalBytes > MAX_OBSERVATION_BYTES, originalBytes, projectedBytes },
    };
  });
  return {
    artifacts,
    reduction: {
      total: observations.length,
      included: artifacts.length,
      omitted: observations.length - artifacts.length,
      maxItems: MAX_OBSERVATIONS,
      maxBytesPerObservation: MAX_OBSERVATION_BYTES,
    },
  };
}

function canonicalJson(value: unknown): string {
  const serialized = JSON.stringify(value, (_key, item) =>
    item && typeof item === 'object' && !Array.isArray(item)
      ? Object.fromEntries(
          Object.keys(item)
            .sort()
            .map((key) => [key, item[key]]),
        )
      : item,
  );
  return serialized ?? String(value);
}
