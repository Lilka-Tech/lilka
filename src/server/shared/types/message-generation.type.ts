import type { CustomToolResolution } from '@/server/shared/types/custom-tool-resolution';
import type { AgentCapabilityMode } from '../enums/agents/agent-capability-mode.enum';
import type { ToolExecutionMode } from '../enums/agents/tool-execution-mode.enum';

export type MessageContentPart =
  | { type: 'text'; text: string }
  | {
      type: 'file';
      mediaType: string;
      url: string;
      delivery?: 'native' | 'text';
      dataUrl?: string;
      textPreview?: string;
      name?: string;
      path?: string;
      size?: number;
    }
  | ({ type: string } & Record<string, unknown>);

export type LocalAttachmentRef = {
  path: string;
};

export type WorkspaceContext = {
  currentPath?: string;
  worktree?: {
    repoPath: string;
    worktreePath: string;
    branch: string;
    baseBranch: string;
    taskId: string;
  };
};

export type ParsedUserPrompt = Extract<MessageContentPart, { type: 'text' | 'file' }>;

export type AttachedSkillMetadata = {
  id: string;
  name: string;
  description: string;
  files?: Array<{ path: string }>;
};

export type SubagentDiscoveryContext = {
  depth?: number;
  executeSubagent: (toolName: string, args: Record<string, unknown>) => Promise<unknown>;
};

export type SubagentRole = 'team-leader' | 'worker';

export type ToolSetBuildOptions = {
  onCustomToolResolution?: (resolution: CustomToolResolution) => void;
  toolUseMode?: AgentCapabilityMode;
  skillUseMode?: AgentCapabilityMode;
  mcpUseMode?: AgentCapabilityMode;
  toolExecutionMode?: ToolExecutionMode;
  workspaceCwd?: string;
  skillRefs?: string[];
  attachedSkills?: AttachedSkillMetadata[];
  subagentDiscovery?: SubagentDiscoveryContext;
  currentDepth?: number;
  maxDepth?: number;
  subagentToolNames?: string[];
  subagentRole?: SubagentRole;
  abortSignal?: AbortSignal;
  taskContext?: {
    taskId: string;
    stepId: string | null;
    agencyId: string | null;
    terminalStep?: boolean;
    canExitSubagency?: boolean;
    completionMode?: import('@/server/shared/types/agency-completion-mode').AgencyCompletionMode;
    stepVisitId?: string | null;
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
        startedAt?: string;
        completedAt?: string;
        validation?: { status: string; feedback?: string } | null;
      }>
    >;
  };
  conversationId?: string;
  agentId?: string;
  projectId?: string;
  useRtk?: boolean;
  generationRunId?: string;
};

export type FallbackContinuationHandoff = {
  partialText: string;
  partialStreamParts: StoredStreamPart[];
  failedBackends: Array<{ name: string; type: 'acp' | 'model'; reason: string }>;
};

export type SubagentStreamEvent =
  | { type: 'subagent-start'; subagentId: string; depth: number; role: string }
  | { type: 'subagent-text-delta'; subagentId: string; depth: number; text: string }
  | { type: 'subagent-tool-call'; subagentId: string; depth: number; toolName: string; args: unknown }
  | { type: 'subagent-done'; subagentId: string; depth: number; result: string }
  | { type: 'subagent-error'; subagentId: string; depth: number; error: string };

export type AdvisorStreamEvent =
  | { type: 'advisor-start'; advisorSessionId: string; advisorId: string; advisorName: string; depth: number }
  | { type: 'advisor-text-delta'; advisorSessionId: string; depth: number; text: string }
  | { type: 'advisor-tool-call'; advisorSessionId: string; depth: number; toolName: string; args: unknown }
  | { type: 'advisor-done'; advisorSessionId: string; depth: number; result: string }
  | { type: 'advisor-error'; advisorSessionId: string; depth: number; error: string };

export type ConversationContextCheckpoint = {
  id: string;
  version: number;
  summary: string;
  createdAt: string;
  sourceMessageIds: string[];
  sourceMessageCount: number;
  coveredUntilMessageId?: string | null;
  tokensBefore: number;
  summaryTokens: number;
  retainedTokens: number;
  tokensAfter: number;
  fallbackUsed: boolean;
  backend: 'model' | 'acp';
  continuity: 'replaced' | 'not_retransmitted';
};

export type ConversationStreamEvent =
  | { type: 'generation-progress'; phase: 'preparing' | 'waiting-provider' | 'finalizing' }
  | { type: 'conversation-created'; conversationId: string }
  | { type: 'context-compacted'; checkpoint: ConversationContextCheckpoint }
  | {
      type: 'context-compaction-started';
      activityId: string;
      scope: 'preflight' | 'mid-generation';
      iteration: number;
      estimatedInputTokens?: number;
      safeInputTokens?: number;
      modelCallId?: string;
      checkpointId?: string;
      summary?: string;
      fallbackUsed?: boolean;
    }
  | {
      type: 'context-compaction-completed';
      activityId: string;
      scope: 'preflight' | 'mid-generation';
      iteration: number;
      estimatedInputTokens?: number;
      safeInputTokens?: number;
      modelCallId?: string;
      checkpointId?: string;
      summary?: string;
      fallbackUsed?: boolean;
    }
  | {
      type: 'context-compaction-failed';
      activityId: string;
      scope: 'preflight' | 'mid-generation';
      iteration: number;
      error: string;
    };

export type DomainLanguageModelUsage = {
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
  promptTokens?: number;
  completionTokens?: number;
  reasoningTokens?: number;
  cachedInputTokens?: number;
  costUsd?: number;
  costStatus?: 'local' | 'calculated' | 'unavailable';
  contextWindow?: number;
  effectiveContextWindow?: number;
};

export type DomainProviderMetadata = Record<string, unknown>;

export type StoredStreamPart = {
  type: string;
  [key: string]: unknown;
};

export type AssistantDomainStreamChunk =
  | { type: 'text-delta'; text: string }
  | { type: 'reasoning-delta'; text: string }
  | { type: 'tool-call'; toolCallId?: string; toolName: string; input: unknown; acpKind?: string | null }
  | { type: 'tool-result'; toolCallId?: string; toolName?: string; output: unknown }
  | { type: 'tool-error'; toolCallId?: string; toolName?: string; error: unknown }
  | { type: 'finish'; finishReason?: string; totalUsage?: DomainLanguageModelUsage; providerMetadata?: DomainProviderMetadata }
  | { type: 'finish-step'; finishReason?: string; usage?: DomainLanguageModelUsage; providerMetadata?: DomainProviderMetadata }
  | { type: 'error'; error: unknown }
  | { type: 'stream-event'; eventType: string }
  | { type: 'context-usage'; usedTokens: number; contextWindow: number; effectiveContextWindow?: number; source: 'acp' }
  | { type: 'acp-commands'; commands: Array<{ name: string; description: string; inputHint?: string | null }> }
  | {
      type: 'acp-user-prompt';
      requestId: string;
      toolCallId?: string;
      title?: string;
      method: 'cursor/ask_question' | 'elicitation/create';
      questions: Array<{
        id: string;
        prompt: string;
        allowMultiple: boolean;
        options: Array<{ id: string; label: string }>;
      }>;
      status: 'pending';
    }
  | {
      type: 'acp-user-prompt-resolved';
      requestId: string;
      outcome: 'answered' | 'skipped' | 'cancelled' | 'declined';
      answers?: Array<{ questionId: string; selectedOptionIds: string[] }>;
    }
  | {
      type: 'provider-fallback';
      from: string;
      to: string;
      providerType: 'model' | 'acp';
      reason?: string;
      hadToolActivity?: boolean;
      continuationPartsCount?: number;
    };

export type GenerationInterruptionCode = 'stream_idle_timeout' | 'provider_connection_lost' | 'runtime_restart' | 'fallback_exhausted';

export type GenerationInterruptedChunk = {
  type: 'generation-interrupted';
  code: GenerationInterruptionCode;
  message: string;
  canResend: boolean;
  interruptedBackend?: string;
  timeoutMs?: number;
};

export type MessageStreamChunk = (
  | AssistantDomainStreamChunk
  | SubagentStreamEvent
  | AdvisorStreamEvent
  | ConversationStreamEvent
  | GenerationInterruptedChunk
) & {
  occurredAt?: string;
};

export type AssistantGenerationResult = {
  text: string;
  streamParts: StoredStreamPart[];
  usage?: DomainLanguageModelUsage;
  finishReason?: string;
  providerMetadata?: DomainProviderMetadata;
};

export type SubagentGenerationResult = {
  text: string;
  usage?: DomainLanguageModelUsage;
  finishReason?: string;
  providerMetadata?: DomainProviderMetadata;
};

export type AdvisorGenerationResult = {
  text: string;
  advisorId?: string;
  advisorName?: string;
  usage?: DomainLanguageModelUsage;
  finishReason?: string;
  providerMetadata?: DomainProviderMetadata;
  /** Present when the consultation failed a guard (nonexistent, self, allow-list, ACP, depth). */
  error?: string;
  errorCode?:
    | 'ADVISOR_NOT_FOUND'
    | 'ADVISOR_SELF_CONSULT'
    | 'ADVISOR_NOT_ALLOWED'
    | 'ADVISOR_NOT_LLM'
    | 'ADVISOR_MAX_DEPTH'
    | 'ADVISOR_AMBIGUOUS'
    | 'ADVISOR_OUT_OF_SCOPE'
    | 'ADVISOR_EMPTY_QUESTION';
};

// biome-ignore lint/suspicious/noExplicitAny: tool executors are adapter-defined SDK boundary functions.
type DomainToolExecute = (...args: any[]) => unknown | Promise<unknown>;

export type DomainToolSet = Record<
  string,
  {
    description?: string;
    inputSchema: unknown;
    execute?: DomainToolExecute;
  }
>;

export const SUBAGENT_TOOL_NAMES = ['spawn_subagent', 'spawn_subagent_team', 'submit_result'] as const;

/**
 * Names of the advisor consultation tool. Unlike subagent tools, `ask_advisor` is a
 * regular, assignable catalog tool (group `ai`) that any agent may be granted. It is
 * still executed like a subagent tool — intercepted in the generation stream — because
 * it needs the caller agent, model, and user settings that are unavailable to the plain
 * tool registry.
 */
export const ASK_ADVISOR_TOOL_NAMES = ['ask_advisor'] as const;

/**
 * Tools that must be intercepted in the generation stream (not executed by the plain
 * registry) because they run another LLM turn. Combines subagent tools and the advisor tool.
 */
export const ADVISOR_STYLE_TOOL_NAMES = [...SUBAGENT_TOOL_NAMES, ...ASK_ADVISOR_TOOL_NAMES] as const;

export function isSubagentToolAvailable(toolName: string, context?: { currentDepth?: number; maxDepth?: number; subagentRole?: SubagentRole }): boolean {
  if (!(SUBAGENT_TOOL_NAMES as readonly string[]).includes(toolName)) return true;
  if (!context) return false;
  const depth = context.currentDepth ?? 0;
  const maxDepth = context.maxDepth ?? 3;
  if (toolName === 'spawn_subagent_team') return depth === 0;
  if (toolName === 'spawn_subagent') return depth > 0 && context.subagentRole !== 'worker' && depth + 1 < maxDepth;
  return true;
}
export const SKILL_ACCESS_TOOL_NAMES = ['search_skills', 'read_skill', 'execute_skill_script'] as const;
