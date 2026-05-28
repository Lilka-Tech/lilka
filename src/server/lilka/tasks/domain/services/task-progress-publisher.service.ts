import { Injectable } from '@nestjs/common';
import { ConversationMessageType } from '@/server/shared/enums/conversations/conversation-message-type.enum';
import type { ExecutableAgencyStep, QualityGateResult } from '../../domain/use-cases/types';
import type { TaskProgressChunk } from '../dtos/task.dto';
import { TaskStreamService } from '../services/task-stream.service';

@Injectable()
export class TaskProgressPublisher {
  constructor(private readonly stream: TaskStreamService) {}

  publishStepStart(taskId: string, step: ExecutableAgencyStep, attempt: number): void {
    this.stream.publishChunk({
      taskId,
      stepId: step.id,
      stepName: step.name,
      agentName: step.agent?.name ?? step.subAgency?.name ?? step.name,
      type: ConversationMessageType.STEP_START,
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
      type: ConversationMessageType.STEP_DONE,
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
      type: ConversationMessageType.QUALITY_GATE_RESULT,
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
