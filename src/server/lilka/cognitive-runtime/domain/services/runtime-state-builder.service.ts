import { createHash } from 'node:crypto';
import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import type { ToolParametersSchema } from '@/server/lilka/tools/domain/types/tool.types';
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
    const fingerprint = {
      agentId: input.agent.id,
      goal: input.goal ?? '',
      tools: input.availableTools.map((tool) => tool.name).sort(),
      toolSchemas: Object.keys(input.toolArgumentSchemas ?? {}).sort(),
      agents: (input.availableAgents ?? []).map((agent) => agent.agentId).sort(),
      memory: (input.memoryCandidates ?? []).map((item) => `${item.scope}:${item.authorized}`).sort(),
      knowledge: (input.knowledgeCandidates ?? []).map((item) => item.chunkId).sort(),
      workflow: (input.workflowTransitions ?? []).map((item) => `${item.kind}:${item.targetStepId ?? ''}`).sort(),
      conversationId: input.conversationId ?? '',
      taskId: input.taskId ?? '',
      stepId: input.stepId ?? '',
      agencyId: input.agencyId ?? '',
      modelCallId: input.modelCallId ?? '',
      toolPermissionCount: input.toolPermissionCount,
      sandboxFlags: (input.sandboxFlags ?? []).slice().sort(),
      constraints: input.constraints ?? {},
      artifacts: (input.artifacts ?? []).map((item) => `${item.kind}:${item.summary}`).sort(),
    };

    const stateVersion = createHash('sha256').update(JSON.stringify(fingerprint)).digest('hex').slice(0, 16);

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
      constraints: input.constraints,
      artifacts: input.artifacts,
      permissions: {
        toolUseMode: input.agent.toolUseMode,
        toolPermissionCount: input.toolPermissionCount,
        sandboxFlags: input.sandboxFlags,
      },
    };
  }
}
