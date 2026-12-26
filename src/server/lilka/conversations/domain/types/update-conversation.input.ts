import type { WorkspaceSelection } from '@/server/lilka/projects/worktrees/domain/workspace-selection';
import type { AppendConversationTransitionInput } from '@/server/shared/types/conversation-transition.type';
import type { ExecutionTargetRef } from '@/server/shared/types/execution-target.type';
import type { UUID } from '@/server/shared/types/uuid';

export type UpdateConversationInput = {
  id: UUID;
  title?: string;
  targetId?: UUID;
  targetName?: string | null;
  projectId?: UUID | null;
  linkedTaskId?: UUID | null;
  baselineSha?: string | null;
  workspaceSelection?: WorkspaceSelection | null;
  archived?: never;
  settled?: boolean;
  acpOptions?: Record<string, unknown> | null;
  activeExecutionOverride?: ExecutionTargetRef | null;
  appendTransition?: AppendConversationTransitionInput;
  updatedAt?: Date;
};
