import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AgentsModule } from '@/server/modules/agents/agents.module';
import { CommandsModule } from '@/server/modules/commands/commands.module';
import { ExecutionModule } from '@/server/modules/execution/execution.module';
import { UserSettingsModule } from '@/server/modules/user-settings/user-settings.module';
import { ToolsModule } from '@/server/modules/tools/tools.module';
import { ConversationEntity } from '@/server/modules/conversations/domain/entities/conversation.entity';
import { AiContract } from './domain/contracts/ai.contract';
import { MessageEntity } from './domain/entities/message.entity';
import { MessageMapper } from './domain/mappers/message.mapper';
import { MessageHistoryService } from './domain/services/message-history.service';
import { MessageService } from './domain/services/message.service';
import { SubagentExecutorService } from './domain/services/subagent-executor.service';
import { ToolSetBuilderService } from './domain/services/tool-set-builder.service';
import { AiAdapter } from './outbound/adapters/ai.adapter';
import { AiPort } from './outbound/ports/ai.port';
import { MessageRouter } from './inbound/routers/message.router';

@Module({
  imports: [
    TypeOrmModule.forFeature([MessageEntity, ConversationEntity]),
    UserSettingsModule,
    ToolsModule,
    AgentsModule,
    CommandsModule,
    ExecutionModule,
  ],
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
    MessageRouter,
  ],
  exports: [MessageService, SubagentExecutorService],
})
export class MessagesModule {}
