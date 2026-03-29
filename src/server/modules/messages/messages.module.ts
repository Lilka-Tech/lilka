import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ConversationEntity } from '../conversations/domain/entities/conversation.entity';
import { ToolsModule } from '../tools/tools.module';
import { UserSettingsModule } from '../user-settings/user-settings.module';
import { AiContract } from './domain/contracts/ai.contract';
import { MessageEntity } from './domain/entities/message.entity';
import { MessageMapper } from './domain/mappers/message.mapper';
import { MessageHistoryService } from './domain/services/message-history.service';
import { MessageService } from './domain/services/message.service';
import { SubagentExecutorService } from './domain/services/subagent-executor.service';
import { ToolSetBuilderService } from './domain/services/tool-set-builder.service';
import { AiAdapter } from './outbound/adapters/ai.adapter';
import { AiPort } from './outbound/ports/ai.port';

@Module({
  imports: [TypeOrmModule.forFeature([MessageEntity, ConversationEntity]), UserSettingsModule, ToolsModule],
  providers: [
    MessageService,
    MessageHistoryService,
    MessageMapper,
    ToolSetBuilderService,
    {
      provide: AiContract,
      useClass: AiAdapter,
    },
    AiPort,
    SubagentExecutorService,
  ],
  exports: [MessageService, SubagentExecutorService],
})
export class MessagesModule {}
