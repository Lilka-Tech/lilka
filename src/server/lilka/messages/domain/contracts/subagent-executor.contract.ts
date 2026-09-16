import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import type { ResolvedGuideContext } from '@/server/lilka/guides/domain/guide.types';
import type { MemoryContextBundle } from '@/server/lilka/memories/domain/services/memory-context.types';
import type { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import type { UserSettingsEntity } from '@/server/lilka/user-settings/domain/entities/user-settings.entity';
import type { SubagentGenerationResult, SubagentStreamEvent } from '@/server/shared/types/message-generation.type';

export type SubagentExecutionContext = { projectId?: string | null; conversationId?: string | null; generationRunId?: string | null };

export abstract class SubagentExecutorContract {
  abstract executeSubagentStream(params: {
    parentAgent: AgentEntity;
    model: ModelEntity;
    prompt: string;
    systemPrompt: string;
    depth: number;
    userSettings: UserSettingsEntity;
    memoryContext?: MemoryContextBundle;
    sessionContext?: string;
    guideContext?: ResolvedGuideContext;
    abortSignal?: AbortSignal;
    executionContext?: SubagentExecutionContext;
  }): AsyncGenerator<SubagentStreamEvent, SubagentGenerationResult, unknown>;

  abstract executeTeamStream(params: {
    parentAgent: AgentEntity;
    model: ModelEntity;
    objective: string;
    suggestedTasks: string[];
    leaderSystemPrompt: string;
    depth: number;
    userSettings: UserSettingsEntity;
    memoryContext?: MemoryContextBundle;
    sessionContext?: string;
    guideContext?: ResolvedGuideContext;
    abortSignal?: AbortSignal;
    executionContext?: SubagentExecutionContext;
  }): AsyncGenerator<SubagentStreamEvent, SubagentGenerationResult, unknown>;
}
