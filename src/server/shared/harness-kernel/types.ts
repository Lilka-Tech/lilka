import type { AgencyOutcomeLabel } from '@/server/shared/constants/agency-final-step.constants';
import type { ExecutableAgencyStep, QualityGateBypass, QualityGateResult } from '@/server/lilka/tasks/domain/use-cases/types';
import type { AgencyCompletionMode, StepExecutionRecord } from '@/server/lilka/tasks/domain/types/task.types';

export type HarnessTraversalTraceEntry = {
  stepId: string;
  attempt: number;
  usage?: Record<string, number>;
  qualityPassed?: boolean;
  status: 'completed' | 'failed';
};

export type HarnessTraversalResult = {
  output: string;
  trace: HarnessTraversalTraceEntry[];
  bypasses: QualityGateBypass[];
  taskOutcome?: { label: AgencyOutcomeLabel; output: string } | null;
};

export type HarnessTraversalRuntime = {
  taskId: string;
  cloudRunId?: string;
  input: string;
  originalInput: string;
  collaborationProtocolVersion: number;
  abortSignal: AbortSignal;
  usage: { tokensIn: number; tokensOut: number; costUsd: number | null; costStatus?: 'local' | 'calculated' | 'unavailable' };
  attemptsByStep: Map<string, number>;
  stepExecutions: StepExecutionRecord[];
  completedStepIds: Set<string>;
  agencyStack: string[];
  invocationPath: Array<{ agencyId: string; agencyName?: string; wrapperStepId?: string }>;
  persist: (patch: { stepExecutions?: StepExecutionRecord[]; completedStepIds?: string[]; stepId?: string }) => Promise<void>;
  onStepStart?: (step: ExecutableAgencyStep, attempt: number) => Promise<void>;
  onStepComplete?: (step: ExecutableAgencyStep, attempt: number, input: string, output: string) => Promise<void>;
  onStepFailed?: (step: ExecutableAgencyStep, attempt: number, error: unknown) => Promise<void>;
  onQualityGate?: (step: ExecutableAgencyStep, result: QualityGateResult, attempt: number) => Promise<void>;
  checkpoint?: (stepId: string, payload: Record<string, unknown>) => Promise<void>;
};

export type HarnessAgentStepResult = {
  output: string;
  sendTasks?: Array<{ instruction: string; targetStepId?: string | null; label?: AgencyOutcomeLabel | null }>;
  usage?: Record<string, number>;
};

export type HarnessAgentStepExecutor = (input: {
  runtime: HarnessTraversalRuntime;
  step: ExecutableAgencyStep;
  promptInput: string;
  forceSendTaskHandoff?: boolean;
  completionMode: AgencyCompletionMode;
  systemPrompt: string;
}) => Promise<HarnessAgentStepResult>;

export type PendingStepRoute = {
  targetStepId: string;
  input: string;
  label?: AgencyOutcomeLabel;
};
