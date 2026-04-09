import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AgentsModule } from '@/server/modules/lilka/agents/agents.module';
import { CommandsModule } from '@/server/modules/lilka/commands/commands.module';
import { UserSettingsModule } from '@/server/modules/lilka/user-settings/user-settings.module';
import { ToolsModule } from '@/server/modules/lilka/tools/tools.module';
import { TaskEntity } from '@/server/modules/lilka/tasks/domain/entities/task.entity';
import { AiContract } from './domain/contracts/ai.contract';
import { MessageEntity } from './domain/entities/message.entity';
import { MessageMapper } from './domain/mappers/message.mapper';
import { MessageHistoryService } from './domain/services/message-history.service';
import { MessageService } from './domain/services/message.service';
import { SubagentExecutorService } from './domain/services/subagent-executor.service';
import { ToolApprovalService } from './domain/services/tool-approval.service';
import { ToolSetBuilderService } from './domain/services/tool-set-builder.service';
import { AiAdapter } from './outbound/adapters/ai.adapter';
import { AiPort } from './outbound/ports/ai.port';
import { MessageRouter } from './inbound/routers/message.router';

@Module({
  imports: [
    TypeOrmModule.forFeature([MessageEntity, TaskEntity]),
    UserSettingsModule,
    ToolsModule,
    AgentsModule,
    CommandsModule,
  ],
  providers: [
    MessageService,
    MessageHistoryService,
    MessageMapper,
    ToolSetBuilderService,
    ToolApprovalService,
    {
      provide: AiContract,
      useClass: AiAdapter,
    },
    AiPort,
    SubagentExecutorService,
    MessageRouter,
  ],
  exports: [MessageService, SubagentExecutorService, ToolApprovalService],
})
export class MessagesModule {}
