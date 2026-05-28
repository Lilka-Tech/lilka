import type { ConversationMessageType } from '@/server/shared/enums/conversations/conversation-message-type.enum';
import type { TaskStatus as TaskStatusValue } from '@/server/shared/enums/workflows/task-status.enum';
import type { TaskType as TaskTypeValue } from '@/server/shared/enums/workflows/task-type.enum';
import type { DomainLanguageModelUsage } from '@/server/shared/types/message-generation.type';

export type TaskStatus = TaskStatusValue;
export type TaskType = TaskTypeValue;

export type StepExecutionValidation = {
  status: 'pending' | 'approved' | 'changes_requested';
  feedback?: string;
  updatedAt?: string;
};

export type StepExecutionRecord = {
  stepId: string;
  stepName: string;
  parentStepId?: string | null;
  agentId?: string | null;
  agentName?: string | null;
  agentVersionId?: string | null;
  agentVersionLabel?: string | null;
  input: string;
  output?: string | null;
  status: 'running' | 'completed' | 'failed' | 'skipped';
  attempt?: number;
  startedAt?: string;
  completedAt?: string;
  validation?: StepExecutionValidation;
};

export type AgentVersionSnapshot = {
  stepId: string;
  agentId: string | null;
  agentName: string | null;
  agentVersionId?: string | null;
  agentVersionLabel?: string | null;
};

export type AgencyVersionRecord = {
  id: string;
  versionLabel: string;
  isCurrent: boolean;
};

export type CreateTaskInput = {
  type: TaskType;
  input?: string;
  agencyId?: string;
  stepId?: string;
  commandId?: string;
  targetStepId?: string;
  dependsOnTaskId?: string;
  autoStart?: boolean;
};

export type UpdateTaskInput = {
  id: string;
  input?: string;
  output?: string | null;
  targetStepId?: string;
  dependsOnTaskId?: string;
  status?: TaskStatus;
  stepExecutions?: StepExecutionRecord[];
};

export type QueryTasksInput = {
  type?: TaskType;
  status?: TaskStatus;
  agencyId?: string;
  take?: number;
  offset?: number;
} | undefined;

export type QueryTasksFilter = {
  type?: TaskType;
  status?: TaskStatus;
  agencyId?: string;
};

export type TaskCreatePayload = CreateTaskInput & {
  userProfileId?: string;
  agentId?: string;
};

export type TaskUpdatePayload = {
  id: string;
  input?: string;
  output?: string | null;
  stepId?: string | null;
  targetStepId?: string;
  dependsOnTaskId?: string;
  completedStepIds?: string[];
  stepExecutions?: StepExecutionRecord[];
  agencyVersionId?: string | null;
  agencyVersionLabel?: string | null;
  agentVersions?: AgentVersionSnapshot[];
  status?: TaskStatus;
};

export type TaskProgressChunk = {
  taskId: string;
  stepId?: string;
  stepName?: string;
  agentName?: string;
  type: ConversationMessageType;
  error?: string;
  passed?: boolean;
  feedback?: string;
  attempt?: number;
  maxRetries?: number;
  returnToStepId?: string;
};

export type TaskStepMessageInput = {
  taskId: string;
  stepId: string;
  input: string;
  inputSource?: 'user-input' | 'previous-step-output';
  content?: TaskStepMessageContentPart[];
  attachments?: Array<{ path: string }>;
  context?: { currentPath?: string };
  abortSignal?: AbortSignal;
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
};
