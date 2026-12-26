import { randomUUID } from 'node:crypto';
import { Injectable, Optional } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { MessagesRepository } from '@/server/lilka/messages/domain/repositories/messages.repository';
import { GenerateTaskStepMessageUseCase } from '@/server/lilka/messages/domain/use-cases/generate-task-step-message.use-case';
import type { StoredStreamPart } from '@/server/shared/types/message-generation.type';
import type { UUID } from '@/server/shared/types/uuid';
import { type HumanGateHandoffMessageInput, MessageContract } from '../../domain/contracts/message.contract';
import type { TaskStepMessageInput, TaskStepMessageResult } from '../../domain/types/task.types';

@Injectable()
export class MessageAdapter implements MessageContract {
  constructor(
    @InjectPinoLogger(MessageAdapter.name)
    private readonly logger: PinoLogger,
    private readonly generateTaskStepMessageUseCase: GenerateTaskStepMessageUseCase,
    @Optional() private readonly messagesRepository?: MessagesRepository,
  ) {}

  async generateStepMessage(input: TaskStepMessageInput): Promise<TaskStepMessageResult> {
    this.logger.info(`taskId=${input.taskId} stepId=${input.stepId}`);
    try {
      const result = await this.generateTaskStepMessageUseCase.execute(input);
      this.logger.debug(`completed`);
      return result;
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      this.logger.error(`error=${error.message}`);
      throw error;
    }
  }

  async recordHumanGateHandoff(input: HumanGateHandoffMessageInput): Promise<void> {
    if (!this.messagesRepository) return;
    const toolCallId = `human-gate-${randomUUID()}`;
    const sendTaskInput: Record<string, unknown> = {
      instruction: input.instruction,
      targetStepId: input.targetStepId,
      ...(input.label ? { label: input.label } : {}),
      ...(input.observations ? { observations: input.observations } : {}),
      ...(input.artifacts?.length ? { artifacts: input.artifacts } : {}),
      ...(input.verification ? { verification: input.verification } : {}),
      ...(input.walkthrough ? { walkthrough: input.walkthrough } : {}),
    };
    const streamParts: StoredStreamPart[] = [
      { type: 'text', text: input.instruction },
      { type: 'tool-call', toolCallId, toolName: 'send_task', input: sendTaskInput },
      {
        type: 'tool-result',
        toolCallId,
        toolName: 'send_task',
        output: { success: true, targetStepId: input.targetStepId, reviewer: input.reviewerName ?? 'Human' },
      },
    ];
    await this.messagesRepository.createAssistantTaskMessage(input.taskId as UUID, input.stepId as UUID, {
      text: input.instruction,
      streamParts,
      finishReason: 'stop',
    });
  }
}
