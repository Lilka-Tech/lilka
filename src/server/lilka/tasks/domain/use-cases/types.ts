import type { AgencyOutcomeLabel } from '@/server/shared/constants/agency-final-step.constants';
import type { SharedAgencyStep } from '@/server/shared/types/agency.type';
import type { MessageContract } from '../contracts/message.contract';
import type { TaskEntity } from '../entities/task.entity';
import type {
  AgencyInvocationScope,
  PendingHumanGateState,
  PendingResumeRoute,
  SendTaskHandoff,
  StepExecutionRecord,
  TaskTerminalOutcome,
  TaskUpdatePayload,
} from '../types/task.types';

export type ExecutableAgencyStep = SharedAgencyStep & {
  order?: number | null;
  agencyId?: string;
  agent?: { id: string; name?: string | null } | null;
  subAgency?: { id: string; name?: string | null } | null;
  parentId?: string | null;
  numberOfReexecutions?: number | null;
  parallelChildren?: ExecutableAgencyStep[];
  terminalCapable?: boolean;
  completionMode?: import('../types/task.types').AgencyCompletionMode;
};

export type QualityGateResult = {
  passed: boolean;
  feedback: string;
  walkthrough?: string | null;
};

export type QualityGateBypass = {
  stepName: string;
  attempt: number;
  maxRetries: number;
  feedback: string;
};

export type StepRunResult = {
  output: string;
  attempt: number;
  attemptId?: string;
  stepVisitId?: string;
  sendTasks?: SendTaskHandoff[];
  blockedSendTaskReason?: string | null;
  serverContinuation?: { instruction: string; targetStepId: string; label?: AgencyOutcomeLabel | null };
  subagencyExit?: { output: string; targetStepId?: string | null; failed?: boolean } | null;
  taskOutcome?: { label: AgencyOutcomeLabel; output: string; terminalOutcome?: TaskTerminalOutcome } | null;
  pausedAtHumanGate?: PendingHumanGateState | null;
};

export type ParallelBranchResult =
  | {
      ok: true;
      step: ExecutableAgencyStep;
      output: string;
      sendTasks?: SendTaskHandoff[];
    }
  | { ok: false; step: ExecutableAgencyStep; error: unknown };

export type ExecutionRuntime = {
  task: TaskEntity;
  usage: { tokensIn: number; tokensOut: number; costUsd: number | null; costStatus?: 'local' | 'calculated' | 'unavailable' };
  abortSignal: AbortSignal;
  abortTask: () => void;
  completedStepIds: Set<string>;
  stepExecutions: StepExecutionRecord[];
  attemptsByStep: Map<string, number>;
  persist: (input: Omit<TaskUpdatePayload, 'id'>) => Promise<TaskEntity | null>;
  agencyStack: string[];
  invocationPath: AgencyInvocationScope[];
  messageService: MessageContract;
  onAgentStepStart?: (step: ExecutableAgencyStep, attemptId: string) => Promise<void>;
  onAgentStepEnd?: (step: ExecutableAgencyStep, attemptId: string) => Promise<void>;
  commitTerminalOutcome?: (outcome: TaskTerminalOutcome) => Promise<unknown>;
  runPreCheckTool?: (toolName: string, args: Record<string, unknown>, options: { timeoutMs: number; abortSignal?: AbortSignal }) => Promise<unknown>;
  initialWorkspaceBaseline?: ReadonlyMap<string, string> | null;
  pendingResumeRoute?: PendingResumeRoute | null;
};
