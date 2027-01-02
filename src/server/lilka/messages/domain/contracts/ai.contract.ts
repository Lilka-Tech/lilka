import type { ToolSet } from 'ai';
import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import type { MemoryContextBundle } from '@/server/lilka/memories/domain/services/memory-context.types';
import type { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import type { UserSettingsEntity } from '@/server/lilka/user-settings/domain/entities/user-settings.entity';
import type { ActionCandidate, ActionObservation } from '@/server/shared/types/action-surface';
import type { EngineRef } from '@/server/shared/types/execution-sequence';
import type {
  AssistantGenerationResult,
  AttachedSkillMetadata,
  DomainLanguageModelUsage,
  MessageStreamChunk,
  ParsedUserPrompt,
  WorkspaceContext,
} from '@/server/shared/types/message-generation.type';
import type { MessageEntity } from '../entities/message.entity';
import type { JournalTranscriptRetention } from '../services/journal-transcript-retention';
import type { SubagentExecutionContext } from './subagent-executor.contract';

/** Runtime-owned child execution controls; never populated from model output. */
export type ChildExecutionOptions = {
  depth: number;
  maxDepth: number;
  maxToolSteps: number;
  /** Scoped coordinators finish when their submit_result tool acknowledges a valid synthesis. */
  stopAfterAcceptedSubmit?: boolean;
  maxOutputTokens?: number;
  role: 'advisor' | 'worker' | 'team-leader';
  parentAgentId: string;
  childId: string;
  policySource: 'own' | 'inherit_snapshot';
  /** Dynamic teams keep their coordinator; explicit named advisors may execute their narrowed links in the shared runtime. */
  delegation: 'caller' | 'runtime';
  /** Rebuilds granted tools, including depth-specific child controls, before each refresh. */
  buildTools: () => Promise<ToolSet>;
  ancestorDeniedEngines: EngineRef[];
  agentPath?: string[];
  /** Authorized child snapshot for progressive skill disclosure; the live executor still revalidates permission. */
  attachedSkills?: AttachedSkillMetadata[];
};

export abstract class AiContract {
  generateActionFields?(data: {
    action: ActionCandidate;
    model: ModelEntity;
    agent: AgentEntity;
    userSettings: UserSettingsEntity;
    userMessages: string[];
    observations: ActionObservation[];
    signal?: AbortSignal;
    onProviderRequest?: () => void | Promise<void>;
  }): Promise<{ fields: Record<string, unknown>; usage?: DomainLanguageModelUsage }>;
  abstract generateStream(data: {
    stationHarness?: import('@/server/shared/types/agency.type').StationHarness;
    transcriptRetention?: JournalTranscriptRetention;
    resolveJournalTranscript?: () => Promise<import('@/server/shared/types/message-generation.type').StoredStreamPart[]>;
    agent: AgentEntity;
    userSettings: UserSettingsEntity;
    parsedPrompt: ParsedUserPrompt[];
    history: MessageEntity[];
    model: ModelEntity;
    context?: WorkspaceContext;
    agencyContext?: string;
    memoryContext?: MemoryContextBundle;
    knowledgeContext?: string;
    taskMissionContext?: string;
    conversationContext?: string;
    sessionContext?: string;
    projectId?: string;
    /** Resolved private-memory account/profile identity from the parent execution. */
    userProfileId?: string | null;
    taskId?: string;
    taskContext?: {
      taskId: string;
      stepId: string | null;
      agencyId: string | null;
      terminalStep?: boolean;
      canExitSubagency?: boolean;
      continuousLoop?: boolean;
      completionMode?: import('@/server/lilka/tasks/domain/types/task.types').AgencyCompletionMode;
      stepVisitId?: string | null;
      onSendTaskCaptured?: (handoff: import('@/server/lilka/tasks/domain/types/task.types').SendTaskHandoff) => void;
      finalStepId?: string | null;
      failStepId?: string | null;
      allowedNextStepIds?: string[];
      stepCatalog?: Array<{ id: string; name: string }>;
      resolveStepExecutions?: () => Promise<
        Array<{
          stepId: string;
          stepName: string;
          agentName?: string | null;
          status: string;
          attempt?: number;
          input: string;
          output?: string | null;
          observations?: string | null;
          artifacts?: string[] | null;
          verification?: string | null;
          startedAt?: string;
          completedAt?: string;
          validation?: { status: string; feedback?: string } | null;
        }>
      >;
    };
    conversationId?: string;
    /**
     * The parent conversation id when THIS conversation is a persisted subagent (child). Enables the
     * child-side `ask_parent` tool for the child's own turn so it can ask its parent conversation.
     */
    parentConversationId?: string | null;
    agentId?: string;
    abortSignal?: AbortSignal;
    generationRunId?: string;
    /** Stable journal identity allocated by the caller for this backend attempt. */
    modelCallId?: string;
    /** Called only after Lilka has prepared and budget-validated the request, immediately before provider I/O. */
    onProviderRequest?: () => Promise<void> | void;
    /** Captures only the semantic context prepared for the model; transport and journal metadata stay in their owning records. */
    onContextReady?: (context: Record<string, unknown>) => Promise<void> | void;
    /** Captures the exact serialized provider HTTP request body sent on each model round-trip step. */
    onProviderRequestBody?: (payload: { stepIndex: number; requestBody: unknown; capturedAt: string }) => Promise<void> | void;
    onStreamPart?: (
      part: MessageStreamChunk,
      sourceReference: string,
      modelAttempt: { attempt: number; modelId: string; modelName: string; modelCallId: string; parentSpanId?: string | null },
    ) => Promise<void> | void;
    streamControls?: {
      toolChoice?: 'auto' | 'none' | 'required' | { type: 'tool'; toolName: string };
      activeTools?: string[];
      hasCapturedSendTask?: () => boolean;
    };
    /** Stable execution trace propagated across runtime boundaries. */
    traceId?: string;
    /** Uses non-streaming `generateText` (e.g. after an SSE stall/reset) while preserving the stream contract. */
    preferNonStreaming?: boolean;
    childExecution?: ChildExecutionOptions;
    subagentExecutionContext?: SubagentExecutionContext;
  }): AsyncGenerator<MessageStreamChunk, AssistantGenerationResult, unknown>;
}
