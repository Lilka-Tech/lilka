import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { GenerateTaskStepMessageUseCase } from '@/server/lilka/messages/domain/use-cases/generate-task-step-message.use-case';
import { MessageContract } from '../../domain/contracts/message.contract';
import type { TaskStepMessageInput, TaskStepMessageResult } from '../../domain/types/task.types';

@Injectable()
export class MessageAdapter implements MessageContract {
  constructor(
    @InjectPinoLogger(MessageAdapter.name)
    private readonly logger: PinoLogger,
    private readonly generateTaskStepMessageUseCase: GenerateTaskStepMessageUseCase,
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
}
