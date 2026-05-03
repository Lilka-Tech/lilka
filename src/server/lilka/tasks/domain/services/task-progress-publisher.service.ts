import { Injectable } from '@nestjs/common';
import type { DomainStreamChunk } from '@/server/shared/types/stream-chunk.type';
import type { ExecutableAgencyStep, QualityGateResult } from '../../domain/use-cases/types';
import type { TaskProgressChunk } from '../dtos/task.dto';
import { TaskProgressSerializerContract } from '../contracts/task-progress-serializer.contract';
import { EventPublisherContract } from '../contracts/event-publisher.contract';
import { TaskStreamService } from '../services/task-stream.service';

@Injectable()
export class TaskProgressPublisher {
  constructor(
    private readonly stream: TaskStreamService,
    private readonly taskProgressSerializer: TaskProgressSerializerContract,
    private readonly eventPublisher: EventPublisherContract,
  ) {}

  forwardChunk(taskId: string, chunk: DomainStreamChunk, step: ExecutableAgencyStep): void {
    if (!('type' in chunk)) return;

    const progressChunk: TaskProgressChunk | null = this.taskProgressSerializer.serialize(taskId, chunk);
    if (progressChunk) {
      this.stream.publishChunk({
        ...progressChunk,
        stepId: step.id,
        stepName: step.name,
        agentName: step.agent?.name ?? step.subAgency?.name ?? step.name,
      });
    }
  }

  accumulateUsage(chunk: unknown, usage: { tokensIn: number; tokensOut: number; costUsd: number | null }): void {
    if (!chunk || typeof chunk !== 'object' || !('type' in chunk)) return;
    const c = chunk as {
      type: string;
      usage?: {
        inputTokens?: number;
        outputTokens?: number;
        promptTokens?: number;
        completionTokens?: number;
        totalInputTokens?: number;
        totalOutputTokens?: number;
      };
    };
    if (c.type !== 'finish' || !c.usage) return;
    const tokensIn = c.usage.inputTokens ?? c.usage.promptTokens ?? c.usage.totalInputTokens ?? 0;
    const tokensOut = c.usage.outputTokens ?? c.usage.completionTokens ?? c.usage.totalOutputTokens ?? 0;
    usage.tokensIn += tokensIn;
    usage.tokensOut += tokensOut;
  }

  publishStepStart(taskId: string, step: ExecutableAgencyStep, attempt: number): void {
    this.stream.publishChunk({
      taskId,
      stepId: step.id,
      stepName: step.name,
      agentName: step.agent?.name ?? step.subAgency?.name ?? step.name,
      type: 'step-start',
      attempt,
      maxRetries: step.isQualityGate ? (step.maxRetries ?? 3) : undefined,
      returnToStepId: step.returnToStepId ?? undefined,
    });
  }

  publishStepDone(taskId: string, step: ExecutableAgencyStep, attempt: number): void {
    this.stream.publishChunk({
      taskId,
      stepId: step.id,
      stepName: step.name,
      agentName: step.agent?.name ?? step.subAgency?.name ?? step.name,
      type: 'step-done',
      attempt,
      maxRetries: step.isQualityGate ? (step.maxRetries ?? 3) : undefined,
      returnToStepId: step.returnToStepId ?? undefined,
    });
  }

  publishQualityGateResult(taskId: string, step: ExecutableAgencyStep, result: QualityGateResult, attempt: number): void {
    this.stream.publishChunk({
      taskId,
      stepId: step.id,
      stepName: step.name,
      agentName: step.agent?.name ?? step.subAgency?.name ?? step.name,
      type: 'quality-gate-result',
      passed: result.passed,
      feedback: result.feedback,
      attempt,
      maxRetries: step.maxRetries ?? 3,
      returnToStepId: step.returnToStepId ?? undefined,
    });
  }

  publishChunk(chunk: TaskProgressChunk): void {
    this.stream.publishChunk(chunk);
  }
}
