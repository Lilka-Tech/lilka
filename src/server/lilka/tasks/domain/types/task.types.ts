import type { WorkspaceExecutionSnapshot, WorkspaceRequest, WorkspaceSelection } from '@/server/lilka/projects/worktrees/domain/workspace-selection';
import type { AgencyOutcomeLabel } from '@/server/shared/constants/agency-final-step.constants';
import type { StepKind } from '@/server/shared/constants/step-kind.constants';
import type { TaskStatus as TaskStatusValue } from '@/server/shared/enums/workflows/task-status.enum';
import type { TaskType as TaskTypeValue } from '@/server/shared/enums/workflows/task-type.enum';
import type { StepMaxRetriesExceededPolicy } from '@/server/shared/types/agency.type';
import type { DomainLanguageModelUsage, MessageStreamChunk, WorkspaceContext } from '@/server/shared/types/message-generation.type';
import type { SendTaskHandoff } from '@/server/shared/types/send-task-handoff.type';
import type { WorkspaceStrategy } from '../enums/workspace-strategy.enum';

export type TaskStatus = TaskStatusValue;
export type TaskType = TaskTypeValue;

export type StepExecutionValidation = {
  status: 'pending' | 'approved' | 'changes_requested';
  feedback?: string;
  updatedAt?: string;
};

import type { AgencyCompletionMode } from '@/server/shared/types/agency-completion-mode';

export type { AgencyCompletionMode } from '@/server/shared/types/agency-completion-mode';

export type AgencyInvocationScope = {
  agencyId: string;
  agencyName: string;
  wrapperStepId: string;
  wrapperStepName: string;
  wrapperVisitId: string;
  wrapperAttempt: number;
};

export type StepExecutionRecord = {
  /** Stable identity for one traversal visit. Re-executions inside that visit share it. */
  visitId?: string;
  agencyId?: string | null;
  invocationPath?: AgencyInvocationScope[];
  stepId: string;
  stepName: string;
  parentStepId?: string | null;
  agentId?: string | null;
  agentName?: string | null;
  input: string;
  output?: string | null;
  status: 'running' | 'waiting_human' | 'completed' | 'failed' | 'skipped';
  attempt?: number;
  startedAt?: string;
  completedAt?: string;
  observations?: string | null;
  artifacts?: string[] | null;
  verification?: string | null;
  walkthrough?: string | null;
  validation?: StepExecutionValidation;
};

export type { SendTaskHandoff };

export type PendingHumanGateDestination = {
  id: string;
  name: string;
  description?: string | null;
  stepKind: StepKind;
  agentName?: string | null;
  isReturn: boolean;
  isTerminal: boolean;
};

export type PendingHumanGateHandoff = {
  fromStepId?: string | null;
  fromStationName?: string | null;
  instruction: string;
  observations?: string | null;
  artifacts?: string[] | null;
  verification?: string | null;
  rawInput: string;
};

export type PendingHumanGateState = {
  stepId: string;
  stepName: string;
  stepDescription?: string | null;
  visitId: string;
  attempt: number;
  agencyId: string;
  invocationPath: AgencyInvocationScope[];
  completionMode: AgencyCompletionMode;
  allowedNextStepIds: string[];
  finalStepId: string | null;
  failStepId: string | null;
  destinations: PendingHumanGateDestination[];
  receivedHandoff: PendingHumanGateHandoff;
  suggestedWalkthrough?: string | null;
  pausedAt: string;
};

export type PendingResumeRoute = {
  agencyId: string;
  invocationPath: AgencyInvocationScope[];
  targetStepId: string;
  input: string;
  instruction: string;
  label?: AgencyOutcomeLabel;
  observations?: string | null;
  artifacts?: string[] | null;
  verification?: string | null;
  walkthrough?: string | null;
  resolvedAt: string;
  resolvedBy: string;
};

export type LineTopologyStepSummary = {
  id: string;
  name: string;
  description?: string | null;
  stepKind?: StepKind;
  /** Parallel membership, not a route to or from the branch. */
  parentId?: string | null;
  returnStepId?: string | null;
  allowedNextStepIds?: string[];
  agentName?: string | null;
  subAgencyName?: string | null;
  qualityGate?: {
    approvedStepId: string;
    retryStepId: string | null;
    maxRetries: number;
    onMaxRetriesExceeded: StepMaxRetriesExceededPolicy;
  };
};

export type AgentIdentitySnapshot = {
  stepId: string;
  agentId: string | null;
  agentName: string | null;
};

export type TaskExecutionVenue = 'local' | 'cloud';

export type PlatformAuthInput = {
  accessToken: string;
  tenantId: string;
};

export type CloudTaskDispatchPayload = {
  id: string;
  tenantId: string;
  projectId: string;
  agencyId: string;
  cloudRunId: string;
  status: TaskStatus;
  executionVenue: 'cloud';
  trigger: Record<string, unknown>;
  output: string | null;
  terminalAt: string | null;
  createdAt: string;
  updatedAt: string;
};
export type CreateTaskInput = {
  /** Server-resolved initiating principal; public task DTOs never accept this field. */
  userProfileId?: string;
  /** Server-generated identity used to provision a workspace before persistence. */
  id?: string;
  type: TaskType;
  title?: string | null;
  input?: string;
  agencyId?: string;
  projectId?: string;
  triggerExecution?: import('@/server/lilka/triggers/domain/types/trigger-execution.types').TriggerExecutionEnvelope;
  agentId?: string;
  stepId?: string;
  commandId?: string;
  targetStepId?: string;
  startStepId?: string;
  dependsOnTaskId?: string;
  spawnedByTaskId?: string;
  /** Runtime-owned conversation context used to inherit its workspace lineage. */
  conversationId?: string;
  attachments?: Array<{ path: string; mimeType?: string }>;
  context?: { currentPath?: string; originConversationId?: string; originAgentId?: string; originModelId?: string };
  autoStart?: boolean;
  useWorktree?: boolean;
  worktreeBaseBranch?: string | null;
  prAgentId?: string | null;
  workspaceStrategy?: WorkspaceStrategy;
  workspaceSelection?: WorkspaceSelection | null;
  workspaceExecutionSnapshot?: WorkspaceExecutionSnapshot | null;
  workspace?: WorkspaceRequest;
  workspaceBaseSha?: string | null;
  executionVenue?: TaskExecutionVenue;
  platformAuth?: PlatformAuthInput;
};

export type UpdateTaskInput = {
  id: string;
  title?: string | null;
  input?: string;
  output?: string | null;
  targetStepId?: string;
  dependsOnTaskId?: string;
  status?: TaskStatus;
  stepExecutions?: StepExecutionRecord[];
  archivedAt?: never;
};

export type QueryTasksInput =
  | {
      type?: TaskType;
      status?: TaskStatus;
      agencyId?: string;
      projectId?: string;
      take?: number;
      offset?: number;
    }
  | undefined;

export type QueryTasksFilter = {
  type?: TaskType;
  status?: TaskStatus;
  agencyId?: string;
  projectId?: string;
};

export type TaskCreatePayload = CreateTaskInput & {
  userProfileId?: string;
  agentId?: string;
};

export type TaskUpdatePayload = {
  id: string;
  title?: string | null;
  input?: string;
  output?: string | null;
  stepId?: string | null;
  targetStepId?: string;
  startStepId?: string;
  dependsOnTaskId?: string;
  completedStepIds?: string[];
  stepExecutions?: StepExecutionRecord[];
  agentVersions?: AgentIdentitySnapshot[];
  status?: TaskStatus;
  worktreeBranch?: string | null;
  worktreePath?: string | null;
  worktreeHeadSha?: string | null;
  agentFinalReport?: string | null;
  worktreePersistedAt?: Date | null;
  workspaceStrategy?: WorkspaceStrategy | null;
  workspaceBaseSha?: string | null;
  workspaceExecutionSnapshot?: WorkspaceExecutionSnapshot | null;
  taskRevisionId?: string | null;
  terminalOutcome?: TaskTerminalOutcome | null;
  pendingHumanGate?: PendingHumanGateState | null;
  pendingResumeRoute?: PendingResumeRoute | null;
  archivedAt?: Date | null;
};

export type TaskTerminalOutcome = {
  status: 'completed' | 'failed' | 'cancelled';
  summary: string | null;
  walkthrough?: string | null;
  validation?: string | null;
  revisionId?: string | null;
  failureCode?: string | null;
  failureMessage?: string | null;
  evidence?: Array<{ kind: string; ref: string; label?: string }>;
  reason?: string | null;
  executionAttemptId?: string | null;
};

export type TaskStepMessageInput = {
  taskId: string;
  collaborationProtocolVersion?: number | null;
  /** Stable identity of the workflow attempt that owns every backend/model call, including protocol nudges. */
  attemptId?: string | null;
  /** Stable identity of one traversal visit; repeated executions in the visit share it. */
  stepVisitId?: string | null;
  projectId?: string | null;
  commandId?: string | null;
  stepId?: string | null;
  agentId?: string | null;
  agencyId?: string | null;
  stepName?: string;
  stepDescription?: string | null;
  stepKind?: StepKind;
  stepAttempt?: number;
  stepMaxAttempts?: number;
  entryStepId?: string | null;
  lineTopologySteps?: LineTopologyStepSummary[];
  taskTitle?: string | null;
  input: string;
  originalTaskInput?: string;
  /** Trusted traversal metadata; not a public tool input. */
  delegatedAgencyExecution?: boolean;
  inputSource?: 'user-input' | 'previous-step-output';
  content?: TaskStepMessageContentPart[];
  attachments?: Array<{ path: string; mimeType?: string }>;
  context?: WorkspaceContext;
  abortSignal?: AbortSignal;
  canExitSubagency?: boolean;
  terminalStep?: boolean;
  continuousLoop?: boolean;
  completionMode?: AgencyCompletionMode;
  forceSendTaskHandoff?: boolean;
  forceCompletionMode?: AgencyCompletionMode;
  onChunk?: (chunk: MessageStreamChunk) => void;
  resolveStepExecutions?: () => Promise<StepExecutionRecord[]>;
};

export type TaskStepMessageContentPart =
  | { type: 'text'; text: string }
  | {
      type: 'image' | 'file';
      attachmentId: string;
      name: string;
      mimeType: string;
      size: number;
      dataUrl?: string;
      textPreview?: string;
      path?: string;
      delivery?: 'native' | 'text';
    };

export type TaskStepMessageResult = {
  messageId: string;
  output: string;
  usage?: DomainLanguageModelUsage;
  sendTasks?: SendTaskHandoff[];
  blockedSendTaskReason?: string | null;
  subagencyExit?: { output: string; targetStepId?: string | null } | null;
};
