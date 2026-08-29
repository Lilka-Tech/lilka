import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import type { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import type { UserSettingsEntity } from '@/server/lilka/user-settings/domain/entities/user-settings.entity';
import type { AssistantGenerationResult, MessageStreamChunk, ParsedUserPrompt, ToolSetBuildOptions, WorkspaceContext } from '@/server/shared/types/message-generation.type';
import type { MessageEntity } from '../entities/message.entity';

export abstract class AiContract {
  abstract generateStream(data: {
    agent: AgentEntity;
    userSettings: UserSettingsEntity;
    parsedPrompt: ParsedUserPrompt[];
    history: MessageEntity[];
    model: ModelEntity;
    context?: WorkspaceContext;
    memoryContext?: string;
    conversationContext?: string;
    projectId?: string;
    taskId?: string;
    taskContext?: {
      taskId: string;
      stepId: string | null;
      agencyId: string | null;
      tigRootId?: string | null;
      terminalStep?: boolean;
      canExitSubagency?: boolean;
      finalStepId?: string | null;
      failStepId?: string | null;
      resolveStepExecutions?: () => Promise<
        Array<{
          stepId: string;
          stepName: string;
          agentName?: string | null;
          status: string;
          attempt?: number;
          input: string;
          output?: string | null;
          startedAt?: string;
          completedAt?: string;
          validation?: { status: string; feedback?: string } | null;
        }>
      >;
      commitTerminalOutcome?: (input: {
        status: 'completed' | 'failed' | 'cancelled';
        summary: string;
        validation?: string | null;
        revisionId?: string | null;
        failureCode?: string | null;
        failureMessage?: string | null;
        evidence?: Array<{ kind: string; ref: string; label?: string }>;
      }) => Promise<{ terminalOutcomeId: string; duplicate: boolean; outcome: unknown }>;
    };
    conversationId?: string;
    agentId?: string;
    abortSignal?: AbortSignal;
    /** Stable journal identity allocated by the caller for this backend attempt. */
    modelCallId?: string;
    tigGitContext?: ToolSetBuildOptions['tigGitContext'];
    /** Includes the stable modelCallId used by request, streamed parts, fallback and response lifecycle. */
    onContextReady?: (context: Record<string, unknown> & { modelCallId?: string }) => Promise<void> | void;
    onStreamPart?: (
      part: MessageStreamChunk,
      sourceReference: string,
      modelAttempt: { attempt: number; modelId: string; modelName: string; modelCallId: string; parentSpanId?: string | null },
    ) => Promise<void> | void;
    streamControls?: {
      toolChoice?: 'auto' | 'none' | 'required' | { type: 'tool'; toolName: string };
      activeTools?: string[];
    };
  }): AsyncGenerator<MessageStreamChunk, AssistantGenerationResult, unknown>;

  abstract generateConversationTitle(data: {
    agent: AgentEntity;
    userSettings: UserSettingsEntity;
    model: ModelEntity;
    userPrompt: string;
    abortSignal?: AbortSignal;
  }): Promise<string>;
}
