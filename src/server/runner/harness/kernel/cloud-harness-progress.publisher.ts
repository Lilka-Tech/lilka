import { Injectable } from '@nestjs/common';
import { CloudTaskProjectionService } from '@/server/api/cloud-tasks/domain/services/cloud-task-projection.service';
import type { ExecutableAgencyStep, QualityGateResult } from '@/server/lilka/tasks/domain/use-cases/types';

export type CloudHarnessProgressEvent = {
  type: 'step.started' | 'step.completed' | 'step.failed' | 'quality_gate.result' | 'step.attempt.completed';
  stepId: string;
  attempt: number;
  payload: Record<string, unknown>;
};

export type CloudHarnessProgressSink = (event: CloudHarnessProgressEvent) => Promise<void>;

@Injectable()
export class CloudHarnessProgressPublisher {
  constructor(private readonly cloudTasks: CloudTaskProjectionService) {}

  createSink(cloudRunId: string, emit?: (type: string, payload: Record<string, unknown>) => Promise<void>): CloudHarnessProgressSink {
    return async (event) => {
      await emit?.(event.type, { stepId: event.stepId, attempt: event.attempt, ...event.payload });
      if (event.type === 'step.completed' && typeof event.payload.output === 'string') {
        await this.cloudTasks.appendAgentComment({
          cloudRunId,
          stepId: event.stepId,
          body: event.payload.output,
        });
      }
    };
  }

  async publishStepStart(sink: CloudHarnessProgressSink, step: ExecutableAgencyStep, attempt: number): Promise<void> {
    await sink({ type: 'step.started', stepId: step.id, attempt, payload: { stepName: step.name } });
  }

  async publishStepComplete(
    sink: CloudHarnessProgressSink,
    step: ExecutableAgencyStep,
    attempt: number,
    output: string,
    usage?: Record<string, number>,
  ): Promise<void> {
    await sink({
      type: 'step.completed',
      stepId: step.id,
      attempt,
      payload: { output, outputBytes: Buffer.byteLength(output), usage: usage ?? {} },
    });
    await sink({
      type: 'step.attempt.completed',
      stepId: step.id,
      attempt,
      payload: { outputBytes: Buffer.byteLength(output), usage: usage ?? {} },
    });
  }

  async publishStepFailed(sink: CloudHarnessProgressSink, step: ExecutableAgencyStep, attempt: number, error: unknown): Promise<void> {
    await sink({
      type: 'step.failed',
      stepId: step.id,
      attempt,
      payload: { error: error instanceof Error ? error.message : String(error) },
    });
  }

  async publishQualityGateResult(
    sink: CloudHarnessProgressSink,
    step: ExecutableAgencyStep,
    result: QualityGateResult,
    attempt: number,
  ): Promise<void> {
    await sink({
      type: 'quality_gate.result',
      stepId: step.id,
      attempt,
      payload: { passed: result.passed, feedback: result.feedback },
    });
  }
}
