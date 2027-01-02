import type { AdvisorPolicy } from '@/server/shared/types/advisor-policy';
import type { CustomToolResolution } from '@/server/shared/types/custom-tool-resolution';
import type { AgentCapabilityMode } from '../enums/agents/agent-capability-mode.enum';
import type { ToolExecutionMode } from '../enums/agents/tool-execution-mode.enum';
import type { ActionSurfaceChunk } from './action-surface';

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
  originConversationId?: string;
  originAgentId?: string;
  originModelId?: string;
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

/**
 * Background worker owner used by the team leader loop. The leader keeps its
 * stream running while workers execute, so a spawn launched through this
 * runtime returns a handle instead of blocking on the worker.
 */
export type SubagentWorkerRuntime = {
  launch: (args: Record<string, unknown>) => Promise<{ workerId: string; status: 'running' }>;
};

export type SubagentDiscoveryContext = {
  depth?: number;
  executeSubagent: (toolName: string, args: Record<string, unknown>) => Promise<unknown>;
  /**
   * Streaming variant for verbs that produce progress events (spawn). Yields the
   * same events the native executor emits and ends with the terminal result.
   */
  streamSubagent?: (toolName: string, args: Record<string, unknown>) => AsyncGenerator<SubagentStreamEvent, SubagentGenerationResult, unknown>;
  /** Present in the team leader loop: spawns run in the background. */
  workerRuntime?: SubagentWorkerRuntime;
  /**
   * True when the surrounding turn loop can pause on an `ask_parent` control
   * envelope and resume with the parent's answer in a fresh turn. When false,
   * the delegation context answers the question inline (blocking) instead.
   */
  pauseParent?: boolean;
};

export type SubagentRole = 'team-leader' | 'worker';

export type EvalSandboxPolicy = {
  enabled: true;
  rootDir: string;
  allowShell: boolean;
  allowedTools?: string[];
  allowNetwork?: boolean;
};

export type ToolSetBuildOptions = {
  evalSandbox?: EvalSandboxPolicy;
  stationHarness?: import('./agency.type').StationHarness;
  /** Server-captured account assertion for this run; never supplied by the model. */
  memoryPrincipal?: string | null;
  activeModel?: import('./ai-provider.type').AiModelConfig | null;
  supportModel?: import('./ai-provider.type').AiModelConfig | null;
  agentCapabilityModels?: import('@/shared/models/capability-defaults.schema').AgentCapabilityModelsConfig | null;
  deniedToolNames?: string[];
  deniedToolPacks?: string[];
  agentName?: string | null;
  /** Agnostic actor identity (identical surface for agent and subagent). */
  actor?: import('@/shared/dotagents-sdk').DotAgentsActor | null;
  engineCapabilities?: import('./agent-harness-engine-capabilities').AgentHarnessEngineCapabilities;
  onCustomToolResolution?: (resolution: CustomToolResolution) => void;
  /** Reports dynamically loaded or proxied runtime tools (e.g. `.agents/tools/` or agency runtime helpers) so execution context reflects the true discovery catalog. */
  onDiscoveryCatalogTools?: (tools: Array<{ name: string; group: string }>) => void;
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
  /**
   * True when the conversation running this turn is a PERSISTED subagent (has a parentConversationId).
   * Enables `ask_parent` for a persisted child's own turn even at depth 0 (it is otherwise depth-gated
   * for ephemeral in-process workers). Additive: never removes availability.
   */
  hasParentConversation?: boolean;
  abortSignal?: AbortSignal;
  taskContext?: {
    taskId: string;
    stepId: string | null;
    agencyId: string | null;
    terminalStep?: boolean;
    canExitSubagency?: boolean;
    continuousLoop?: boolean;
    completionMode?: import('@/server/shared/types/agency-completion-mode').AgencyCompletionMode;
    stepVisitId?: string | null;
    onSendTaskCaptured?: (handoff: import('@/server/shared/types/send-task-handoff.type').SendTaskHandoff) => void;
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
        walkthrough?: string | null;
        startedAt?: string;
        completedAt?: string;
        validation?: { status: string; feedback?: string } | null;
      }>
    >;
  };
  conversationId?: string;
  agentId?: string;
  projectId?: string;
  toolAfterPlan?: import('../hooks/tool-after-plan').ResolvedToolAfterPlan;
  /** ACP bridge owns hooks for its named tools; avoid a second native wrapper. */
  toolLifecycleOwner?: 'native' | 'acp';
  generationRunId?: string;
  /**
   * Synthetic advisor tools granted to this agent, keyed by tool name (`ask_advisor_<slug>`),
   * each bound to a single advisor agent id. The stream interception layer resolves the bound
   * advisor from this map when it sees a matching tool call.
   */
  advisorBindings?: Record<
    string,
    {
      advisorAgentId: string;
      advisorName: string;
      advisorPolicy?: AdvisorPolicy | null;
    }
  >;
};

export type FallbackContinuationHandoff = {
  partialText: string;
  partialStreamParts: StoredStreamPart[];
  failedBackends: Array<{
    name: string;
    type: 'acp' | 'model';
    reason: string;
  }>;
};

export type SubagentStreamEvent =
  | { type: 'subagent-start'; subagentId: string; depth: number; role: string }
  | {
      type: 'subagent-text-delta';
      subagentId: string;
      depth: number;
      text: string;
    }
  | {
      type: 'subagent-tool-call';
      subagentId: string;
      depth: number;
      toolName: string;
      args: unknown;
    }
  | {
      type: 'subagent-question';
      subagentId: string;
      depth: number;
      questionId: string;
      question: string;
      context?: string;
    }
  | {
      type: 'subagent-answer';
      subagentId: string;
      depth: number;
      questionId: string;
      answer: string;
    }
  | { type: 'subagent-done'; subagentId: string; depth: number; result: string }
  | {
      type: 'subagent-error';
      subagentId: string;
      depth: number;
      error: string;
    };

export type CodeModeStreamEvent =
  | {
      type: 'code-mode-tool-call';
      parentToolCallId?: string;
      toolCallId: string;
      toolName: string;
      input: unknown;
    }
  | {
      type: 'code-mode-tool-result';
      parentToolCallId?: string;
      toolCallId: string;
      toolName: string;
      output?: unknown;
      error?: string;
      status: 'done' | 'error';
    }
  | {
      type: 'code-mode-log';
      parentToolCallId?: string;
      level: 'log' | 'warn' | 'error';
      text: string;
    };

export type AdvisorStreamEvent =
  | {
      type: 'advisor-start';
      advisorSessionId: string;
      advisorId: string;
      advisorName: string;
      depth: number;
      callerAgentId?: string;
      input?: string;
      sharedContext?: string;
      control?: 'consult' | 'transfer';
      contextPolicy?: {
        includeMemory: boolean;
        includeKnowledge: boolean;
      };
    }
  | {
      type: 'advisor-text-delta';
      advisorSessionId: string;
      depth: number;
      text: string;
    }
  | {
      type: 'advisor-tool-call';
      advisorSessionId: string;
      depth: number;
      toolName: string;
      args: unknown;
    }
  | {
      type: 'advisor-done';
      advisorSessionId: string;
      depth: number;
      result: string;
      controlOwnerId?: string;
      control?: 'consult' | 'transfer';
    }
  | {
      type: 'advisor-error';
      advisorSessionId: string;
      depth: number;
      error: string;
    };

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
  | {
      type: 'generation-progress';
      phase: 'preparing' | 'waiting-provider' | 'finalizing';
    }
  | {
      type: 'closed-observation';
      presentationOmitted?: false;
      id: string;
      proposalId: string;
      capability: { kind: string; id: string; transport?: string };
      arguments: Record<string, unknown>;
      ok: boolean;
      value?: unknown;
      error?: string;
      evidence: string[];
    }
  | {
      type: 'closed-observation';
      presentationOmitted: true;
      reason: string;
      originalBytes: number;
      detailReference: { endpoint: string; conversationId?: string; runId: string; observationIndex?: number };
    }
  | {
      type: 'closed-input-request';
      requestId: string;
      version: number;
      schema: Record<string, unknown>;
    }
  | { type: 'closed-execution-result'; result: unknown }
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
  cacheWriteTokens?: number;
  costUsd?: number;
  costStatus?: 'local' | 'calculated' | 'unavailable';
  contextWindow?: number;
  effectiveContextWindow?: number;
  tokenAccuracy?: 'exact' | 'estimated';
  acpProviderId?: string;
  acpProviderName?: string;
  acpRegistryId?: string;
  acpModel?: string;
  acpSessionId?: string;
};

/** Frozen conversation identities captured when an agent sends a message. */
export type ConversationMessageProvenance = {
  sourceConversationId: string;
  sourceConversationTitle: string;
  targetConversationId: string;
  targetConversationTitle: string;
  message: string;
};

/** Receipt of durable delivery, independent of the outcome of model inference. */
export type SubagentDeliveryReceipt = {
  operationId?: string;
  attempt?: number;
  attemptHistory?: Array<{ generationRunId: string; executionStatus: 'failed' | 'cancelled'; text: string; error?: string }>;
  receiptId: string;
  messageId: string;
  sourceMessageId: string;
  generationRunId: string;
  subagentId: string;
  conversationId: string;
  deliveryStatus: 'received';
  executionStatus: 'processing' | 'completed' | 'failed' | 'cancelled';
  conversationMessage: ConversationMessageProvenance;
  text: string;
  error?: string;
};

export type DomainProviderMetadata = Record<string, unknown>;

/** Explicit durable transcript source. Inline arrays remain the legacy representation. */
export type JournalTranscriptReferencePart = {
  type: 'journal-transcript-reference';
  version: 1;
  executionId: string;
  throughSequence: number;
} & ({ ownerKind: 'conversation' | 'inline-child' } | { ownerKind: 'task'; taskInputMessageId: string });

export type StoredStreamPart = {
  type: string;
  [key: string]: unknown;
};

export type AssistantDomainStreamChunk =
  | { type: 'text-delta'; text: string }
  | { type: 'reasoning-delta'; text: string }
  | {
      type: 'tool-call';
      toolCallId?: string;
      toolName: string;
      input: unknown;
      inputReplaced?: boolean;
      acpKind?: string | null;
    }
  | {
      type: 'tool-result';
      toolCallId?: string;
      toolName?: string;
      output: unknown;
      preliminary?: boolean;
    }
  | {
      type: 'tool-error';
      toolCallId?: string;
      toolName?: string;
      error: unknown;
    }
  | {
      type: 'finish';
      finishReason?: string;
      totalUsage?: DomainLanguageModelUsage;
      providerMetadata?: DomainProviderMetadata;
    }
  | {
      type: 'finish-step';
      finishReason?: string;
      usage?: DomainLanguageModelUsage;
      providerMetadata?: DomainProviderMetadata;
    }
  | { type: 'error'; error: unknown }
  | { type: 'stream-event'; eventType: string }
  | {
      type: 'context-usage';
      usedTokens: number;
      contextWindow: number;
      effectiveContextWindow?: number;
      source: 'acp';
    }
  | {
      type: 'acp-commands';
      commands: Array<{
        name: string;
        description: string;
        inputHint?: string | null;
      }>;
    }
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
    }
  | {
      type: 'a2ui-message';
      message: Record<string, unknown>;
      lineIndex?: number;
    }
  | { type: 'a2ui-error'; code: string; details?: string; rawLine?: string };

export type GenerationInterruptionCode =
  | 'stream_idle_timeout'
  | 'provider_connection_lost'
  | 'runtime_restart'
  | 'fallback_exhausted'
  | 'hook_configuration_error'
  | 'internal_error';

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
  | ActionSurfaceChunk
  | SubagentStreamEvent
  | CodeModeStreamEvent
  | AdvisorStreamEvent
  | ConversationStreamEvent
  | GenerationInterruptedChunk
) & {
  occurredAt?: string;
};

export type AssistantGenerationResult = {
  /** Server-owned durable anchor saved atomically with a transcript reference. */
  journalTranscriptAnchor?: { executionId: string; modelCallId: string };
  text: string;
  streamParts: StoredStreamPart[];
  usage?: DomainLanguageModelUsage;
  finishReason?: string;
  providerMetadata?: DomainProviderMetadata;
};

export type SubagentGenerationResult = {
  text: string;
  subagentId?: string;
  conversationId?: string;
  results?: SubagentGenerationResult[];
  error?: string;
  errorCode?: string;
  cancelled?: boolean;
  conversationMessage?: ConversationMessageProvenance;
  receiptId?: string;
  messageId?: string;
  sourceMessageId?: string;
  generationRunId?: string;
  deliveryStatus?: 'received';
  executionStatus?: SubagentDeliveryReceipt['executionStatus'];
  usage?: DomainLanguageModelUsage;
  finishReason?: string;
  providerMetadata?: DomainProviderMetadata;
};

export type AdvisorGenerationResult = {
  text: string;
  control?: 'consult' | 'transfer';
  controlOwnerId?: string;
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
    | 'ADVISOR_EMPTY_QUESTION'
    | 'ADVISOR_ANCESTRY_CYCLE';
};

// biome-ignore lint/suspicious/noExplicitAny: tool executors are adapter-defined SDK boundary functions.
type DomainToolExecute = (...args: any[]) => unknown | Promise<unknown>;

export type DomainToolSet = Record<
  string,
  {
    description?: string;
    inputSchema: unknown;
    actionProviderId?: import('./action-surface').ActionProviderId;
    actionPolicy?: Partial<import('./action-surface').ActionPolicy>;
    execute?: DomainToolExecute;
  }
>;

export const SUBAGENT_TOOL_NAMES = ['spawn_subagent', 'spawn_subagent_team', 'submit_result', 'ask_parent'] as const;

/**
 * Root-addressable subagent tools: unlike {@link SUBAGENT_TOOL_NAMES} (ephemeral, in-process
 * workers subject to depth rules), these address a PERSISTED subagent (a child conversation) by id.
 * `message_subagent` runs a turn on the child conversation and returns its reply. It is available to
 * the owning conversation (the parent), i.e. effective when granted — it is not depth-gated.
 */
export const SUBAGENT_MESSAGE_TOOL_NAMES = ['message_subagent', 'inspect_subagent_delivery'] as const;

/** True when `name` addresses a persisted subagent (child conversation) by id. */
export function isSubagentMessageToolName(name: string): boolean {
  return (SUBAGENT_MESSAGE_TOOL_NAMES as readonly string[]).includes(name);
}

/**
 * Prefix of the per-advisor synthetic tools. Each advisor agent publishes exactly one tool
 * named `ask_advisor_<slug>` that consults that specific agent. Kept in sync with
 * `ADVISOR_TOOL_PREFIX` in the tools domain (`advisor-tool-name.ts`); duplicated here to keep
 * this shared type module free of server-module imports.
 */
export const ADVISOR_TOOL_NAME_PREFIX = 'ask_advisor_';

/** True when `name` is a per-advisor synthetic tool (`ask_advisor_<slug>`). */
export function isAdvisorStyleToolName(name: string): boolean {
  return name.startsWith(ADVISOR_TOOL_NAME_PREFIX) && name.length > ADVISOR_TOOL_NAME_PREFIX.length;
}

/**
 * Subagent verbs whose direct-call interception is retired because a DotAgents bridge now
 * provides a real executor. They stay in the logical subagent tool families above, but the
 * generation stream no longer needs to synthesize an executor for them.
 */
export const BRIDGED_SUBAGENT_TOOL_NAMES = ['inspect_subagent_delivery', 'message_subagent'] as const;

/** True when `name` is a subagent verb executed by a DotAgents bridge instead of the interceptor. */
export function isBridgedSubagentToolName(name: string): boolean {
  return (BRIDGED_SUBAGENT_TOOL_NAMES as readonly string[]).includes(name);
}

/**
 * True when a tool must be intercepted in the generation stream (not executed by the plain
 * registry) because it runs another LLM turn: subagent tools (exact match) or any per-advisor
 * tool (prefix match), except verbs already owned by a DotAgents bridge.
 */
export function isStreamInterceptedToolName(name: string): boolean {
  if (isBridgedSubagentToolName(name)) return false;
  return (SUBAGENT_TOOL_NAMES as readonly string[]).includes(name) || isSubagentMessageToolName(name) || isAdvisorStyleToolName(name);
}

export function isSubagentToolAvailable(
  toolName: string,
  context?: {
    currentDepth?: number;
    maxDepth?: number;
    subagentRole?: SubagentRole;
    hasParentConversation?: boolean;
  },
): boolean {
  // `message_subagent` addresses a persisted child conversation; it is not depth-gated and is
  // effective whenever granted (the owning/parent conversation can message its subagents).
  if (isSubagentMessageToolName(toolName)) return true;
  if (!(SUBAGENT_TOOL_NAMES as readonly string[]).includes(toolName)) return true;
  if (!context) return false;
  const depth = context.currentDepth ?? 0;
  const maxDepth = context.maxDepth ?? 3;
  if (toolName === 'spawn_subagent_team') return depth === 0;
  if (toolName === 'spawn_subagent') return depth > 0 && context.subagentRole !== 'worker' && depth + 1 < maxDepth;
  // `ask_parent` lets a running subagent pause and ask its parent a question.
  // It is meaningful once there IS a parent above: either an in-process parent turn
  // (depth > 0, the ephemeral spawn_subagent/leader case) OR when THIS conversation is
  // a persisted subagent (a child conversation with a parentConversationId), in which
  // case the question is routed to the parent conversation even at depth 0.
  if (toolName === 'ask_parent') return depth > 0 || context.hasParentConversation === true;
  if (toolName === 'submit_result') return depth > 0;
  return true;
}
export const SKILL_ACCESS_TOOL_NAMES = ['search_skills', 'read_skill', 'execute_skill_script'] as const;

/** Absolute in-memory observation cursor; durable journal source cursors remain separate. */
export type ConversationGenerationTransportChunk = (
  | MessageStreamChunk
  | {
      type: 'stream-resync-required';
      runId: string;
      conversationId?: string;
      baseEventIndex: number;
      nextEventIndex: number;
      status: string;
      pendingPrompts: unknown[];
      closedInputRequest: unknown;
      presentationDeferred: true;
    }
) & { eventIndex: number };
