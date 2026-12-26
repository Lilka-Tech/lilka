import type { ClosedExecutionInput, ClosedExecutionResult } from '@/server/lilka/messages/domain/services/resumable-agent-executor.service';
import type { ConversationKind } from '@/server/shared/enums/conversations/conversation-kind.enum';
import type { ConversationSurface } from '@/server/shared/enums/conversations/conversation-surface.enum';
import type { ExecutionTargetRef } from '@/server/shared/types/execution-target.type';
import type { ConversationMessageProvenance, LocalAttachmentRef, ParsedUserPrompt, WorkspaceContext } from '@/server/shared/types/message-generation.type';
import type { UUID } from '@/server/shared/types/uuid';
import type { SubagentExecutionContext } from '../contracts/subagent-executor.contract';

export type StartConversationGenerationInput = {
  conversationId?: UUID;
  userPrompt: string;
  /** Server-owned attribution for messages sent by another conversation. */
  conversationMessage?: ConversationMessageProvenance;
  /** Runtime-only delivery recovery: reuse the validated incoming USER, never accepted from HTTP/model payloads. */
  resumeUserMessageId?: UUID;
  /** Runtime continuation of the latest interrupted/failed turn without persisting a new USER message. */
  continueGeneration?: boolean;
  /** Reuse captured context and skip lifecycle effects for a validated failed delivery attempt. */
  deliveryRecovery?: boolean;
  /** Runtime callback after the incoming message and its attribution are durable, before inference. */
  onUserMessagePersisted?: (input: { messageId: UUID; generationRunId: UUID }) => Promise<void> | void;
  /** Runtime-owned ancestry for a persisted child; never accepted from a model or HTTP payload. */
  subagentExecutionContext?: SubagentExecutionContext;
  agentId: UUID;
  title?: string;
  kind?: ConversationKind;
  surface?: ConversationSurface;
  projectId?: UUID;
  commandId?: UUID;
  commandOrigin?: 'harness' | 'acp-native';
  commandName?: string;
  attachments?: LocalAttachmentRef[];
  uploadedAttachmentParts?: ParsedUserPrompt[];
  context?: WorkspaceContext;
  abortSignal?: AbortSignal;
  warmSessionId?: UUID;
  editFromMessageId?: UUID;
  accountUserId?: UUID;
  generationRunId?: UUID;
  requestStartedAt?: number;
  lifecycleTrigger?: 'conversation' | 'child' | 'manual' | 'schedule' | 'goal';
  parentRunId?: string;
  hookActionPath?: string[];
  /** Internal Hook execution only: borrow the conversation engine, never its tools or prompt. */
  compressionSourceAgentId?: UUID;
  hookEngineSourceAgentId?: UUID;
  /** Hook-only explicit model override for the first model engine of the run. */
  hookModelOverride?: import('@/server/lilka/models/domain/entities/model.entity').ModelEntity;
  /** Explicit per-run model override (works even when the agent has an empty execution sequence). */
  modelOverride?: import('@/server/lilka/models/domain/entities/model.entity').ModelEntity;
  /** Explicit per-run execution target override (model+credential, ACP+model, or agent). */
  executionOverride?: ExecutionTargetRef | null;
  /** Structured `@agente` / `@harness>modelo` targets explicitly referenced by the user. */
  mentionedTargets?: ExecutionTargetRef[];
  parentConversationId?: UUID;
};

export type ClosedExecutionCheckpoint = {
  runId: UUID;
  ownerId: UUID;
  requestId: string;
  version: number;
  schema: Record<string, unknown>;
  pendingProposalId: string;
  observationReferences: string[];
  completedEffectFingerprints: string[];
  observations?: ClosedExecutionResult['observations'];
  trace?: ClosedExecutionResult['trace'];
  steps?: number;
  effects?: number;
  values?: Record<string, unknown>;
  startInput?: StartConversationGenerationInput;
};

export type SuspendClosedExecutionInput = Omit<ClosedExecutionCheckpoint, 'version' | 'values'>;

export type ClosedConversationExecutionSession = {
  ownerId: UUID;
  startInput?: StartConversationGenerationInput;
  persistResult?(result: ClosedExecutionResult): Promise<void>;
  execution: ClosedExecutionInput;
  resume(values: Record<string, unknown>, checkpoint: ClosedExecutionCheckpoint): ClosedExecutionInput;
};
