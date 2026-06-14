import { Injectable, Optional } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { DeepPartial } from 'typeorm';
import { InactivityDebounceService } from '@/server/lilka/scheduler/domain/services/inactivity-debounce.service';
import { ImprovementSignalType } from '@/server/shared/enums/improvements/improvement-signal-type.enum';
import { MemoryScopeType } from '@/server/shared/enums/memories/memory-scope-type.enum';
import type { UUID } from '@/server/shared/types/uuid';
import { ImprovementSignalContract } from '../contracts/improvement-signal.contract';
import type { MessageEntity } from '../entities/message.entity';
import { MessagesRepository } from '../repositories/messages.repository';

@Injectable()
export class UpdateMessageUseCase {
  constructor(
    private readonly messagesRepository: MessagesRepository,
    @InjectPinoLogger(UpdateMessageUseCase.name)
    private readonly logger: PinoLogger,
    private readonly inactivityDebounce: InactivityDebounceService,
    @Optional() private readonly improvementSignals?: ImprovementSignalContract,
  ) {}

  async execute({ id, ...data }: DeepPartial<MessageEntity> & { id: UUID }): Promise<MessageEntity> {
    this.inactivityDebounce.resetTimer();
    this.logger.info(`Updating message: ${JSON.stringify({ id })}`);

    const shouldCaptureSignal = this.improvementSignals && (data.content !== undefined || data.input !== undefined || data.output !== undefined);
    const before = shouldCaptureSignal ? await this.messagesRepository.findById(id) : null;
    const message = await this.messagesRepository.updateMessage(id, data);
    if (this.improvementSignals && before) {
      await this.captureImprovementSignal({
        type: ImprovementSignalType.MESSAGE_EDIT,
        scopeType: before.conversationId ? MemoryScopeType.CONVERSATION : MemoryScopeType.USER,
        scopeId: before.conversationId ?? null,
        content: `Message edited: ${id}`,
        source: 'message.updateMessage',
        conversationId: before.conversationId ?? null,
        messageId: id,
        taskId: before.taskId ?? null,
        stepId: before.stepId ?? null,
        metadata: {
          before: { content: before.content, input: before.input ?? null, output: before.output ?? null },
          after: { content: message.content, input: message.input ?? null, output: message.output ?? null },
        },
      });
    }

    this.logger.info(`Updated message: ${JSON.stringify({ id: message.id })}`);

    return message;
  }

  private async captureImprovementSignal(input: Parameters<ImprovementSignalContract['create']>[0]): Promise<void> {
    try {
      await this.improvementSignals?.create(input);
    } catch (error) {
      this.logger.warn(`Failed to capture improvement signal: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
}
