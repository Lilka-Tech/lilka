import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import type { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import type { UserSettingsEntity } from '@/server/lilka/user-settings/domain/entities/user-settings.entity';
import type { AssistantGenerationResult, MessageStreamChunk, ParsedUserPrompt, WorkspaceContext } from '@/server/shared/types/message-generation.type';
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
      lineageId?: string | null;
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
    };
    conversationId?: string;
    agentId?: string;
    abortSignal?: AbortSignal;
    onContextReady?: (context: Record<string, unknown>) => Promise<void> | void;
    onStreamPart?: (
      part: MessageStreamChunk,
      sourceReference: string,
      modelAttempt: { attempt: number; modelId: string; modelName: string; parentSpanId?: string | null },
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
