import type { ClosedExecutionInput, ClosedExecutionResult } from '@/server/lilka/messages/domain/services/resumable-agent-executor.service';
import type { ConversationKind } from '@/server/shared/enums/conversations/conversation-kind.enum';
import type { ConversationSurface } from '@/server/shared/enums/conversations/conversation-surface.enum';
import type { DecisionGraphV1 } from '@/server/shared/types/decision-graph';
import type { LocalAttachmentRef, ParsedUserPrompt, WorkspaceContext } from '@/server/shared/types/message-generation.type';
import type { UUID } from '@/server/shared/types/uuid';
import type { SystemOneResumeState } from './system-one-resume.types';

export type StartConversationGenerationInput = {
  conversationId?: UUID;
  userPrompt: string;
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
  lifecycleTrigger?: 'conversation' | 'child' | 'manual' | 'schedule';
  parentRunId?: string;
  systemOneResume?: SystemOneResumeState;
  decisionGraphSnapshot?: DecisionGraphV1;
  hookActionPath?: string[];
  /** Internal Hook execution only: borrow the conversation engine, never its tools or prompt. */
  compressionSourceAgentId?: UUID;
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
