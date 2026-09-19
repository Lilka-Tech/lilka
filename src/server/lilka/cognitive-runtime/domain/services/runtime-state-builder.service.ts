import { createHash } from 'node:crypto';
import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { ExecutionStrategy } from '@/server/shared/enums/cognitive-runtime/execution-strategy.enum';
import type { ToolParametersSchema } from '@/server/shared/types/tool-parameters-schema';
import type {
  DecisionDomain,
  KnowledgeChunkCandidate,
  MemoryScopeCandidate,
  RuntimeArtifactSummary,
  RuntimeConstraints,
  RuntimeStateSnapshot,
  SubagentCandidate,
  WorkflowTransitionCandidate,
} from '../types/decision.types';
import { permitsOpenExecution } from './execution-strategy';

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
  artifacts?: RuntimeArtifactSummary[];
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
    const constraints = input.agent.cognitivePolicy
      ? {
          ...input.constraints,
          allowSystem2: input.constraints?.allowSystem2 !== false && permitsOpenExecution(input.agent.cognitivePolicy),
        }
      : input.agent.executionStrategy === ExecutionStrategy.SYSTEM_1_ONLY
        ? { ...input.constraints, allowSystem2: false }
        : input.constraints;
    const fingerprint = {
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
      projectId: input.projectId ?? '',
      conversationId: input.conversationId ?? '',
      taskId: input.taskId ?? '',
      stepId: input.stepId ?? '',
      agencyId: input.agencyId ?? '',
      modelCallId: input.modelCallId ?? '',
      toolPermissionCount: input.toolPermissionCount,
      sandboxFlags: (input.sandboxFlags ?? []).slice().sort(),
      constraints: constraints ?? {},
      artifacts: input.artifacts ?? [],
    };

    const stateVersion = createHash('sha256')
      .update(
        JSON.stringify(fingerprint, (_key, value) =>
          value && typeof value === 'object' && !Array.isArray(value)
            ? Object.fromEntries(
                Object.keys(value)
                  .sort()
                  .map((key) => [key, value[key]]),
              )
            : value,
        ),
      )
      .digest('hex')
      .slice(0, 16);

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
      artifacts: input.artifacts,
      permissions: {
        toolUseMode: input.agent.toolUseMode,
        toolPermissionCount: input.toolPermissionCount,
        sandboxFlags: input.sandboxFlags,
      },
    };
  }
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
            ?.filter((artifact) => artifact.kind === 'tool' || artifact.kind === 'tool-result')
            .slice(-6)
            .map((artifact) => ({
              ...artifact,
              summary: artifact.summary.slice(0, 2_000),
            })),
        }
      : {}),
  };
}
