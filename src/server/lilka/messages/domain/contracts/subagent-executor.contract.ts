import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import type { MemoryContextBundle } from '@/server/lilka/memories/domain/services/memory-context.types';
import type { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import type { UserSettingsEntity } from '@/server/lilka/user-settings/domain/entities/user-settings.entity';
import type { EngineRef } from '@/server/shared/types/execution-sequence';
import type { SubagentGenerationResult, SubagentStreamEvent } from '@/server/shared/types/message-generation.type';

export type SubagentExecutionContext = {
  /** Root ownership shared by every descendant provider request. */
  admissionTeamId?: string;
  projectId?: string | null;
  /** Exact workspace boundary inherited from the parent runtime; never inferred from process cwd. */
  workspaceRoot?: string;
  conversationId?: string | null;
  generationRunId?: string | null;
  traceId?: string;
  userProfileId?: string | null;
  /** Runtime identity and boundaries propagated through nested delegation. */
  childId?: string;
  currentDepth?: number;
  /** Absolute recursion boundary inherited from every ancestor; children may only narrow it. */
  maxDepth?: number;
  parentAgentId?: string;
  /** Persisted Agent identities already present in the normal Agent-as-Tool call chain. */
  agentPath?: string[];
  policySource?: 'own' | 'inherit_snapshot';
  ancestorDeniedEngines?: EngineRef[];
  /** Blocks nested self-delegation inside a worker spawned by self-delegation. */
  disableSelfDelegation?: boolean;
};

export abstract class SubagentExecutorContract {
  abstract executeSubagentStream(params: {
    parentAgent: AgentEntity;
    model: ModelEntity;
    prompt: string;
    name?: string;
    systemPrompt: string;
    depth: number;
    userSettings: UserSettingsEntity;
    memoryContext?: MemoryContextBundle;
    sessionContext?: string;
    abortSignal?: AbortSignal;
    executionContext?: SubagentExecutionContext;
  }): AsyncGenerator<SubagentStreamEvent, SubagentGenerationResult, unknown>;

  abstract executeTeamStream(params: {
    parentAgent: AgentEntity;
    model: ModelEntity;
    objective: string;
    suggestedTasks: string[];
    leaderSystemPrompt: string;
    leaderName?: string;
    depth: number;
    userSettings: UserSettingsEntity;
    memoryContext?: MemoryContextBundle;
    sessionContext?: string;
    abortSignal?: AbortSignal;
    executionContext?: SubagentExecutionContext;
  }): AsyncGenerator<SubagentStreamEvent, SubagentGenerationResult, unknown>;
}
