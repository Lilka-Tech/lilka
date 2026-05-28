import { Injectable } from '@nestjs/common';
import { ConversationMessageType } from '@/server/shared/enums/conversations/conversation-message-type.enum';
import type { MessageStreamChunk } from '@/server/shared/types/message-generation.type';
import type { TaskExecutionEvent } from '../dtos/task-execution.dto';
import type { ExecutableAgencyStep, QualityGateResult } from '../use-cases/types';

@Injectable()
export class TaskExecutionEventMapper {
  fromMessageChunk(taskId: string, stepId: string, chunk: MessageStreamChunk): Omit<TaskExecutionEvent, 'id' | 'sequence' | 'createdAt'> | null {
    if (chunk.type === 'text-delta') {
      return {
        source: 'message',
        kind: 'step.message.delta',
        type: ConversationMessageType.TEXT_DELTA,
        taskId,
        stepId,
        text: chunk.text,
        textDelta: chunk.text,
        delta: chunk.text,
      };
    }
    if (chunk.type === 'reasoning-delta') {
      return {
        source: 'message',
        kind: 'step.message.reasoning',
        type: ConversationMessageType.REASONING,
        taskId,
        stepId,
        text: chunk.text,
        textDelta: chunk.text,
        delta: chunk.text,
      };
    }
    if (chunk.type === 'tool-call') {
      return {
        source: 'message',
        kind: 'step.tool.call',
        type: ConversationMessageType.TOOL_CALL,
        taskId,
        stepId,
        toolName: chunk.toolName,
        input: chunk.input,
        args: chunk.input,
      };
    }
    if (chunk.type === 'tool-result') {
      return {
        source: 'message',
        kind: 'step.tool.result',
        type: ConversationMessageType.TOOL_RESULT,
        taskId,
        stepId,
        toolName: chunk.toolName,
        output: chunk.output,
        result: chunk.output,
      };
    }
    if (chunk.type === 'tool-error') {
      return {
        source: 'message',
        kind: 'step.tool.error',
        type: ConversationMessageType.ERROR,
        taskId,
        stepId,
        toolName: chunk.toolName,
        error: this.errorToString(chunk.error),
      };
    }
    if (chunk.type === 'error') {
      return {
        source: 'message',
        kind: 'step.message.error',
        type: ConversationMessageType.ERROR,
        taskId,
        stepId,
        error: this.errorToString(chunk.error),
      };
    }
    return null;
  }

  stepStarted(taskId: string, step: ExecutableAgencyStep, attempt: number): Omit<TaskExecutionEvent, 'id' | 'sequence' | 'createdAt'> {
    return {
      source: 'step',
      kind: 'step.started',
      type: ConversationMessageType.STEP_START,
      taskId,
      stepId: step.id,
      stepName: step.name,
      agentName: step.agent?.name ?? step.subAgency?.name ?? step.name,
      attempt,
      maxRetries: step.isQualityGate ? (step.maxRetries ?? 3) : undefined,
      returnToStepId: step.returnToStepId ?? undefined,
    };
  }

  stepCompleted(taskId: string, step: ExecutableAgencyStep, attempt: number): Omit<TaskExecutionEvent, 'id' | 'sequence' | 'createdAt'> {
    return {
      source: 'step',
      kind: 'step.completed',
      type: ConversationMessageType.STEP_DONE,
      taskId,
      stepId: step.id,
      stepName: step.name,
      agentName: step.agent?.name ?? step.subAgency?.name ?? step.name,
      attempt,
      maxRetries: step.isQualityGate ? (step.maxRetries ?? 3) : undefined,
      returnToStepId: step.returnToStepId ?? undefined,
    };
  }

  stepFailed(taskId: string, step: ExecutableAgencyStep, attempt: number, error: unknown): Omit<TaskExecutionEvent, 'id' | 'sequence' | 'createdAt'> {
    return {
      source: 'step',
      kind: 'step.failed',
      type: ConversationMessageType.ERROR,
      taskId,
      stepId: step.id,
      stepName: step.name,
      agentName: step.agent?.name ?? step.subAgency?.name ?? step.name,
      attempt,
      error: this.errorToString(error),
    };
  }

  qualityGateResult(
    taskId: string,
    step: ExecutableAgencyStep,
    result: QualityGateResult,
    attempt: number,
  ): Omit<TaskExecutionEvent, 'id' | 'sequence' | 'createdAt'> {
    return {
      source: 'step',
      kind: 'step.quality_gate.result',
      type: ConversationMessageType.QUALITY_GATE_RESULT,
      taskId,
      stepId: step.id,
      stepName: step.name,
      agentName: step.agent?.name ?? step.subAgency?.name ?? step.name,
      passed: result.passed,
      feedback: result.feedback,
      attempt,
      maxRetries: step.maxRetries ?? 3,
      returnToStepId: step.returnToStepId ?? undefined,
    };
  }

  messageFinished(input: {
    taskId: string;
    stepId: string;
    messageId?: string;
    finishReason?: string | null;
    usage?: TaskExecutionEvent['usage'];
  }): Omit<TaskExecutionEvent, 'id' | 'sequence' | 'createdAt'> {
    return {
      source: 'message',
      kind: 'step.message.finished',
      type: 'finish',
      taskId: input.taskId,
      stepId: input.stepId,
      messageId: input.messageId,
      finishReason: input.finishReason,
      usage: input.usage,
    };
  }

  private errorToString(error: unknown): string {
    if (error instanceof Error) return error.message;
    if (typeof error === 'string') return error;
    return JSON.stringify(error);
  }
}
