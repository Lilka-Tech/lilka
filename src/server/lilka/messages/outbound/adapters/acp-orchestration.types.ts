import type { SendTaskRouteCatalogEntry } from '@/server/lilka/messages/domain/services/send-task-route-validation';
import type { AgencyCompletionMode } from '@/server/lilka/tasks/domain/types/task.types';

export type AcpOrchestrationIntent =
  | {
      toolName: 'send_task';
      input: {
        instruction: string;
        targetStepId?: string | null;
        label?: string | null;
        observations?: string;
        artifacts?: string[];
        verification?: string;
        walkthrough?: string;
      };
    }
  | {
      toolName: 'post_task_comment';
      input: {
        body: string;
        evidence?: Array<{ kind: 'message' | 'trace_event' | 'tool_event' | 'file' | 'revision' | 'comment'; ref: string; label?: string }>;
      };
    }
  | {
      toolName: 'list_task_comments';
      input: {
        stepId?: string;
        attempt?: number;
        cursor?: string;
        limit?: number;
      };
    };

export type AcpOrchestrationSession = {
  collaborationProtocolVersion?: number;
  terminalStep: boolean;
  continuousLoop?: boolean;
  completionMode?: AgencyCompletionMode;
  finalStepId?: string | null;
  failStepId?: string | null;
  allowedNextStepIds?: string[];
  stepCatalog?: SendTaskRouteCatalogEntry[];
  postTaskComment(input: Extract<AcpOrchestrationIntent, { toolName: 'post_task_comment' }>['input']): Promise<unknown>;
  listTaskComments(input: Extract<AcpOrchestrationIntent, { toolName: 'list_task_comments' }>['input']): Promise<unknown>;
};
