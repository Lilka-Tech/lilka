import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import type { ResolvedGuideContext } from '@/server/lilka/guides/domain/guide.types';
import type { MemoryContextBundle } from '@/server/lilka/memories/domain/services/memory-context.types';
import type { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import type { UserSettingsEntity } from '@/server/lilka/user-settings/domain/entities/user-settings.entity';
import type { AdvisorPolicy } from '@/server/shared/types/advisor-policy';
import { isAdvisorStyleToolName, type MessageStreamChunk, type SubagentGenerationResult } from '@/server/shared/types/message-generation.type';
import type { UUID } from '@/server/shared/types/uuid';
import { AdvisorExecutorContract } from '../../domain/contracts/advisor-executor.contract';
import { type SubagentExecutionContext, SubagentExecutorContract } from '../../domain/contracts/subagent-executor.contract';

export type AgentToolInvocationInput = {
  toolName: string;
  input: unknown;
  agent: AgentEntity;
  model: ModelEntity;
  userSettings: UserSettingsEntity;
  abortSignal?: AbortSignal;
  executionContext?: SubagentExecutionContext;
  advisorBindings?: Record<string, { advisorAgentId: string; advisorName: string; advisorPolicy?: AdvisorPolicy | null }>;
  memoryContext?: MemoryContextBundle;
  sessionContext?: string;
  guideContext?: ResolvedGuideContext;
};

/** Shared Agent-as-Tool dispatch for generative and choice Engines. */
export class AgentToolInvocationAdapter {
  constructor(
    private readonly advisorExecutor: AdvisorExecutorContract,
    private readonly subagentExecutor: SubagentExecutorContract,
  ) {}

  async *invoke(params: AgentToolInvocationInput): AsyncGenerator<MessageStreamChunk, SubagentGenerationResult, unknown> {
    const args = params.input as {
      prompt?: string;
      systemPrompt?: string;
      objective?: string;
      suggestedTasks?: string[];
      leaderSystemPrompt?: string;
      question?: string;
      context?: string;
    };
    const depth = (params.executionContext?.currentDepth ?? 0) + 1;
    if (isAdvisorStyleToolName(params.toolName)) {
      const binding = params.advisorBindings?.[params.toolName];
      if (!binding) return { text: `Error: advisor tool "${params.toolName}" is not available for this agent.` };
      return yield* this.advisorExecutor.consultAdvisorStream({
        callerAgent: params.agent,
        advisorRef: { id: binding.advisorAgentId as UUID },
        question: args.question ?? '',
        context: args.context,
        depth,
        userSettings: params.userSettings,
        guideContext: params.guideContext,
        abortSignal: params.abortSignal,
        executionContext: params.executionContext,
      });
    }
    if (params.toolName === 'spawn_subagent') {
      return yield* this.subagentExecutor.executeSubagentStream({
        parentAgent: params.agent,
        model: params.model,
        prompt: args.prompt ?? '',
        systemPrompt: args.systemPrompt ?? '',
        depth,
        userSettings: params.userSettings,
        memoryContext: params.memoryContext,
        sessionContext: params.sessionContext,
        guideContext: params.guideContext,
        abortSignal: params.abortSignal,
        executionContext: params.executionContext,
      });
    }
    if (params.toolName === 'spawn_subagent_team') {
      return yield* this.subagentExecutor.executeTeamStream({
        parentAgent: params.agent,
        model: params.model,
        objective: args.objective ?? '',
        suggestedTasks: args.suggestedTasks ?? [],
        leaderSystemPrompt: args.leaderSystemPrompt ?? '',
        depth,
        userSettings: params.userSettings,
        memoryContext: params.memoryContext,
        sessionContext: params.sessionContext,
        guideContext: params.guideContext,
        abortSignal: params.abortSignal,
        executionContext: params.executionContext,
      });
    }
    throw new Error('AGENT_TOOL_NOT_AVAILABLE');
  }
}
