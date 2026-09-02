import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import type { MemoryContextBundle } from '@/server/lilka/memories/domain/services/memory-context.types';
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
    agencyContext?: string;
    memoryContext?: MemoryContextBundle;
    knowledgeContext?: string;
    conversationContext?: string;
    projectId?: string;
    taskId?: string;
    taskContext?: {
      taskId: string;
      stepId: string | null;
      agencyId: string | null;
      terminalStep?: boolean;
      canExitSubagency?: boolean;
      completionMode?: import('@/server/lilka/tasks/domain/types/task.types').AgencyCompletionMode;
      stepVisitId?: string | null;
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
    /** Called only after Lilka has prepared and budget-validated the request, immediately before provider I/O. */
    onProviderRequest?: () => Promise<void> | void;
    /** Captures only the semantic context prepared for the model; transport and journal metadata stay in their owning records. */
    onContextReady?: (context: Record<string, unknown>) => Promise<void> | void;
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
}
