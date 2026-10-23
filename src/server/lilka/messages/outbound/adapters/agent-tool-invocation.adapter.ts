import { createHash } from 'node:crypto';
import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import type { MemoryContextBundle } from '@/server/lilka/memories/domain/services/memory-context.types';
import type { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import type { UserSettingsEntity } from '@/server/lilka/user-settings/domain/entities/user-settings.entity';
import type { AdvisorPolicy } from '@/server/shared/types/advisor-policy';
import {
  isAdvisorStyleToolName,
  isSubagentMessageToolName,
  type MessageStreamChunk,
  type SubagentGenerationResult,
} from '@/server/shared/types/message-generation.type';
import type { UUID } from '@/server/shared/types/uuid';
import type { AdvisorExecutorContract } from '../../domain/contracts/advisor-executor.contract';
import type { SubagentExecutionContext, SubagentExecutorContract } from '../../domain/contracts/subagent-executor.contract';
import type { SubagentMessageDispatcherContract } from '../../domain/contracts/subagent-message-dispatcher.contract';

export type AgentToolInvocationInput = {
  toolName: string;
  input: unknown;
  agent: AgentEntity;
  model: ModelEntity;
  userSettings: UserSettingsEntity;
  abortSignal?: AbortSignal;
  executionContext?: SubagentExecutionContext;
  advisorBindings?: Record<
    string,
    {
      advisorAgentId: string;
      advisorName: string;
      advisorPolicy?: AdvisorPolicy | null;
    }
  >;
  memoryContext?: MemoryContextBundle;
  sessionContext?: string;
};

/** Shared Agent-as-Tool dispatch for generative and choice Engines. */
export class AgentToolInvocationAdapter {
  constructor(
    private readonly advisorExecutor: AdvisorExecutorContract,
    private readonly subagentExecutor: SubagentExecutorContract,
    private readonly subagentMessageDispatcher?: SubagentMessageDispatcherContract,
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
      subagentId?: string;
      message?: string;
      operationId?: string;
      retryFailed?: boolean;
      receiptId?: string;
    };
    const depth = (params.executionContext?.currentDepth ?? 0) + 1;
    if (isSubagentMessageToolName(params.toolName)) {
      if (params.toolName === 'inspect_subagent_delivery') {
        const caller = params.executionContext?.conversationId;
        if (!this.subagentMessageDispatcher || !caller || !args.subagentId || !args.receiptId)
          return { text: 'Error: inspection requires caller conversation, subagentId and receiptId.' };
        try {
          return await this.subagentMessageDispatcher.inspectDelivery({
            callerConversationId: caller as UUID,
            subagentId: args.subagentId as UUID,
            receiptId: args.receiptId,
            accountUserId: params.executionContext?.userProfileId as UUID | undefined,
          });
        } catch (error) {
          return { text: `Error: ${error instanceof Error ? error.message : String(error)}` };
        }
      }
      return await this.messagePersistedSubagent(params, args.subagentId, args.message, args.operationId, args.retryFailed);
    }
    if (params.toolName === 'ask_parent') {
      return await this.askParent(params, args.question, args.context);
    }
    if (isAdvisorStyleToolName(params.toolName)) {
      const binding = params.advisorBindings?.[params.toolName];
      if (!binding)
        return {
          text: `Error: advisor tool "${params.toolName}" is not available for this agent.`,
        };
      return yield* this.advisorExecutor.consultAdvisorStream({
        callerAgent: params.agent,
        advisorRef: { id: binding.advisorAgentId as UUID },
        question: args.question ?? '',
        context: args.context,
        depth,
        userSettings: params.userSettings,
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
        abortSignal: params.abortSignal,
        executionContext: params.executionContext,
      });
    }
    throw new Error('AGENT_TOOL_NOT_AVAILABLE');
  }

  /**
   * Routes a `message_subagent` call: validates scope (the subagent must be a child of the caller's
   * conversation) and runs a turn on that persisted child conversation, returning its reply as the
   * tool result. The caller conversation is taken from the runtime execution context.
   */
  private async messagePersistedSubagent(
    params: AgentToolInvocationInput,
    subagentId: string | undefined,
    message: string | undefined,
    operationId?: string,
    retryFailed?: boolean,
  ): Promise<SubagentGenerationResult> {
    if (!this.subagentMessageDispatcher) {
      return {
        text: 'Error: messaging persisted subagents is not available in this runtime.',
      };
    }
    const callerConversationId = params.executionContext?.conversationId ?? undefined;
    if (!callerConversationId) {
      return {
        text: 'Error: message_subagent can only be used inside a conversation that owns subagents.',
      };
    }
    const targetId = subagentId?.trim();
    if (!targetId) {
      return { text: 'Error: message_subagent requires a "subagentId".' };
    }
    const body = message?.trim();
    if (!body) {
      return {
        text: 'Error: message_subagent requires a non-empty "message".',
      };
    }
    try {
      const result = await this.subagentMessageDispatcher.dispatch({
        callerConversationId: callerConversationId as UUID,
        subagentId: targetId as UUID,
        message: body,
        operationId:
          operationId ??
          (params.executionContext?.generationRunId
            ? `${params.executionContext.generationRunId}:message:${targetId}:${createHash('sha256').update(body).digest('hex')}`
            : undefined),
        retryFailed: retryFailed === true,
        executionContext: params.executionContext
          ? { ...params.executionContext, currentDepth: (params.executionContext.currentDepth ?? 0) + 1, parentAgentId: params.agent.id }
          : undefined,
        abortSignal: params.abortSignal,
        accountUserId: params.executionContext?.userProfileId as UUID | undefined,
      });
      return result;
    } catch (error) {
      return {
        text: `Error: ${error instanceof Error ? error.message : String(error)}`,
      };
    }
  }

  /**
   * Routes an `ask_parent` call from a PERSISTED subagent (a child conversation) to its parent
   * conversation via the dispatcher + dialogue coordinator. Works OUTSIDE an active parent
   * generation: an idle parent is started to answer. The scope is implicit — the question always
   * goes to the caller conversation's own parent — so a subagent can only ever ask ITS parent.
   * Returns the parent's answer, or a graceful fallback when there is no parent or no runtime
   * (e.g. the caller is a root conversation, or persisted-subagent messaging is unavailable).
   */
  private async askParent(params: AgentToolInvocationInput, question: string | undefined, context: string | undefined): Promise<SubagentGenerationResult> {
    const fallback: SubagentGenerationResult = {
      text: 'Proceed using your best judgement.',
    };
    if (!this.subagentMessageDispatcher) return fallback;
    const childConversationId = params.executionContext?.conversationId ?? undefined;
    const body = question?.trim();
    if (!childConversationId || !body) return fallback;
    try {
      const reply = await this.subagentMessageDispatcher.askParentFromChild({
        childConversationId: childConversationId as UUID,
        question: body,
        context: context?.trim() ? context : undefined,
        depth: (params.executionContext?.currentDepth ?? 0) + 1,
        abortSignal: params.abortSignal,
      });
      return { text: reply?.answer ?? fallback.text };
    } catch (error) {
      return {
        text: `Error: ${error instanceof Error ? error.message : String(error)}`,
      };
    }
  }
}
