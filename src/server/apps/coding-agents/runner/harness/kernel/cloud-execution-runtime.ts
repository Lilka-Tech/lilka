import type { HarnessTraversalRuntime } from '@/server/apps/coding-agents/runner/harness/kernel/engine/types';
import type { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';
import type { StepExecutionRecord } from '@/server/lilka/tasks/domain/types/task.types';
import type { ExecutionRuntime } from '@/server/lilka/tasks/domain/use-cases/types';

export type CloudHarnessRuntimeContext = {
  taskId: string;
  cloudRunId: string;
  projectId: string;
  agencyId: string;
  input: string;
  collaborationProtocolVersion?: number;
  abortSignal: AbortSignal;
  persistStepExecutions?: (records: StepExecutionRecord[]) => Promise<void>;
};

export type CloudExecutionRuntime = HarnessTraversalRuntime & {
  task: TaskEntity;
  abortTask: () => void;
  messageService: ExecutionRuntime['messageService'];
};

export function createCloudHarnessRuntime(context: CloudHarnessRuntimeContext): CloudExecutionRuntime {
  const completedStepIds = new Set<string>();
  const stepExecutions: StepExecutionRecord[] = [];
  const attemptsByStep = new Map<string, number>();
  const abortController = new AbortController();
  if (context.abortSignal.aborted) abortController.abort();
  else context.abortSignal.addEventListener('abort', () => abortController.abort(), { once: true });

  const task = {
    id: context.taskId,
    projectId: context.projectId,
    agencyId: context.agencyId,
    input: context.input,
    collaborationProtocolVersion: context.collaborationProtocolVersion ?? 3,
  } as TaskEntity;

  const runtime: CloudExecutionRuntime = {
    task,
    taskId: context.taskId,
    cloudRunId: context.cloudRunId,
    input: context.input,
    originalInput: context.input,
    collaborationProtocolVersion: context.collaborationProtocolVersion ?? 3,
    abortSignal: context.abortSignal,
    abortTask: () => abortController.abort(),
    usage: { tokensIn: 0, tokensOut: 0, costUsd: null, costStatus: 'calculated' },
    attemptsByStep,
    stepExecutions,
    completedStepIds,
    agencyStack: [context.agencyId],
    invocationPath: [{ agencyId: context.agencyId }],
    messageService: {
      generateStepMessage: async () => {
        throw new Error('Cloud harness runtime must not use desktop MessageContract.generateStepMessage');
      },
    },
    persist: async (patch) => {
      if (patch.stepExecutions && context.persistStepExecutions) {
        await context.persistStepExecutions(patch.stepExecutions);
      }
    },
  };

  return runtime;
}

export function attachHarnessRuntimeCallbacks(
  runtime: CloudExecutionRuntime,
  callbacks: Pick<HarnessTraversalRuntime, 'onStepStart' | 'onStepComplete' | 'onStepFailed' | 'onQualityGate' | 'checkpoint'>,
): CloudExecutionRuntime {
  return Object.assign(runtime, callbacks);
}
