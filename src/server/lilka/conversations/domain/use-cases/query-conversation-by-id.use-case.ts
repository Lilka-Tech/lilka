import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { ResultHelper } from '@/server/shared/helpers/result.helper';
import { Result } from '@/server/shared/types/result-helper.type';
import { ConversationEntity } from '../entities/conversation.entity';
import { ConversationRepository } from '../repositories/conversation.repository';

@Injectable()
export class QueryConversationByIdUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly conversationRepository: ConversationRepository,
  ) {
    this.logger.setContext(QueryConversationByIdUseCase.name);
  }

  async execute(id: string): Promise<Result<ConversationEntity | null>> {
    return ResultHelper.executeWithLogs(this.logger, `input=${JSON.stringify({ id })}`, () => this.conversationRepository.findById(id));
  }
}
