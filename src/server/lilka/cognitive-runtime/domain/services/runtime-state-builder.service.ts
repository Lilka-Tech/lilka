import { createHash } from 'node:crypto';
import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { ExecutionStrategy } from '@/server/shared/enums/cognitive-runtime/execution-strategy.enum';
import type { ToolParametersSchema } from '@/server/shared/types/tool-parameters-schema';
import type {
  KnowledgeChunkCandidate,
  MemoryScopeCandidate,
  RuntimeArtifactSummary,
  RuntimeConstraints,
  RuntimeStateSnapshot,
  SubagentCandidate,
  WorkflowTransitionCandidate,
} from '../types/decision.types';

export type RuntimeStateInput = {
  agent: AgentEntity;
  goal?: string;
  availableTools: Array<{ name: string; description: string }>;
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
    const constraints = input.agent.executionStrategy === ExecutionStrategy.SYSTEM_1_ONLY ? { ...input.constraints, allowSystem2: false } : input.constraints;
    const stateVersion = this.stateVersion(input, constraints);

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

  private stateVersion(input: RuntimeStateInput, constraints: RuntimeConstraints | undefined): string {
    const fingerprint = {
      agentId: input.agent.id,
      goal: input.goal ?? '',
      ...this.capabilityFingerprint(input),
      ...this.contextFingerprint(input),
      toolUseMode: input.agent.toolUseMode,
      skillUseMode: input.agent.skillUseMode,
      mcpUseMode: input.agent.mcpUseMode,
      toolPermissionCount: input.toolPermissionCount,
      sandboxFlags: (input.sandboxFlags ?? []).slice().sort(),
      constraints: constraints ?? {},
      artifacts: input.artifacts ?? [],
    };
    return createHash('sha256')
      .update(JSON.stringify(fingerprint, (_key, value) => this.sortObjectKeys(value)))
      .digest('hex')
      .slice(0, 16);
  }

  private capabilityFingerprint(input: RuntimeStateInput) {
    return {
      tools: input.availableTools.toSorted((a, b) => a.name.localeCompare(b.name)),
      toolSchemas: input.toolArgumentSchemas ?? {},
      agents: (input.availableAgents ?? []).toSorted((a, b) => a.agentId.localeCompare(b.agentId)),
      memory: (input.memoryCandidates ?? []).toSorted((a, b) => a.scope.localeCompare(b.scope)),
      knowledge: (input.knowledgeCandidates ?? []).toSorted((a, b) => a.chunkId.localeCompare(b.chunkId)),
      workflow: (input.workflowTransitions ?? []).toSorted((a, b) => this.workflowKey(a).localeCompare(this.workflowKey(b))),
    };
  }

  private workflowKey(transition: WorkflowTransitionCandidate): string {
    return `${transition.kind}:${transition.targetStepId ?? ''}`;
  }

  private contextFingerprint(input: RuntimeStateInput) {
    return {
      projectId: input.projectId ?? '',
      conversationId: input.conversationId ?? '',
      taskId: input.taskId ?? '',
      stepId: input.stepId ?? '',
      agencyId: input.agencyId ?? '',
      modelCallId: input.modelCallId ?? '',
    };
  }

  private sortObjectKeys(value: unknown): unknown {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
    const record = value as Record<string, unknown>;
    return Object.fromEntries(
      Object.keys(record)
        .sort()
        .map((key) => [key, record[key]]),
    );
  }
}
