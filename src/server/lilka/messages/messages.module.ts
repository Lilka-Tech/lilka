import { Global, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AgentsModule } from '@/server/lilka/agents/agents.module';
import { CommandsModule } from '@/server/lilka/commands/commands.module';
import { ToolsModule } from '@/server/lilka/tools/tools.module';
import { UserSettingsModule } from '@/server/lilka/user-settings/user-settings.module';
import { AiPort } from '@/server/shared/ports/ai.port';
import { TasksModule } from '../tasks/tasks.module';
import { AgentContract } from './domain/contracts/agent.contract';
import { AiContract } from './domain/contracts/ai.contract';
import { CommandContract } from './domain/contracts/command.contract';
import { EventPublisherContract } from './domain/contracts/event-publisher.contract';
import { MessageMapperContract } from './domain/contracts/message-mapper.contract';
import { MessageServiceContract } from './domain/contracts/message-service.contract';
import { ModelProviderContract } from './domain/contracts/model-provider.contract';
import { ToolDiscoveryContract } from './domain/contracts/tool-discovery.contract';
import { UserSettingsContract } from './domain/contracts/user-settings.contract';
import { MessageEntity } from './domain/entities/message.entity';
import { MessagesRepository } from './domain/repositories/messages.repository';
import { MessageService } from './domain/services/message.service';
import { MessageHistoryService } from './domain/services/message-history.service';
import { SubagentExecutorService } from './domain/services/subagent-executor.service';
import { ToolApprovalService } from './domain/services/tool-approval.service';
import { ToolSetBuilderService } from './domain/services/tool-set-builder.service';
import { GenerateStreamUseCase } from './domain/use-cases/generate-stream.use-case';
import { GetMessagesByTaskUseCase } from './domain/use-cases/get-messages-by-task.use-case';
import { UpdateMessageUseCase } from './domain/use-cases/update-message.use-case';
import { MessageRouter } from './inbound/routers/message.router';
import { AgentAdapter } from './outbound/adapters/agent.adapter';
import { AiAdapter } from './outbound/adapters/ai.adapter';
import { ChunkHandlerMapFactory } from './outbound/adapters/chunk-handlers/chunk-handler-map';
import { CommandAdapter } from './outbound/adapters/command.adapter';
import { EventPublisherAdapter } from './outbound/adapters/event-publisher.adapter';
import { MessageAdapter } from './outbound/adapters/message.adapter';
import { ModelProviderAdapter } from './outbound/adapters/model-provider.adapter';
import { ToolDiscoveryAdapter } from './outbound/adapters/tool-discovery.adapter';
import { UserSettingsAdapter } from './outbound/adapters/user-settings.adapter';
import { MessageSentListener } from './outbound/listeners/message-sent.listener';
import { MessageMapper } from './outbound/mappers/message.mapper';

@Global()
@Module({
  imports: [
    TypeOrmModule.forFeature([MessageEntity]),
    UserSettingsModule,
    ToolsModule,
    AgentsModule,
    CommandsModule,
    TasksModule,
  ],
  providers: [
    AiPort,
    MessagesRepository,
    MessageService,
    GenerateStreamUseCase,
    UpdateMessageUseCase,
    GetMessagesByTaskUseCase,
    MessageHistoryService,
    MessageMapper,
    ToolSetBuilderService,
    ToolApprovalService,
    ModelProviderAdapter,
    SubagentExecutorService,
    MessageRouter,
    AgentAdapter,
    AiAdapter,
    CommandAdapter,
    ToolDiscoveryAdapter,
    UserSettingsAdapter,
    MessageAdapter,
    ChunkHandlerMapFactory,
    EventPublisherAdapter,
    MessageSentListener,
    {
      provide: EventPublisherContract,
      useClass: EventPublisherAdapter,
    },
    {
      provide: MessageServiceContract,
      useClass: MessageAdapter,
    },
    {
      provide: AiContract,
      useClass: AiAdapter,
    },
    {
      provide: ModelProviderContract,
      useClass: ModelProviderAdapter,
    },
    {
      provide: AgentContract,
      useClass: AgentAdapter,
    },
    {
      provide: CommandContract,
      useClass: CommandAdapter,
    },
    {
      provide: UserSettingsContract,
      useClass: UserSettingsAdapter,
    },
    {
      provide: ToolDiscoveryContract,
      useClass: ToolDiscoveryAdapter,
    },
    {
      provide: MessageMapperContract,
      useClass: MessageMapper,
    },
  ],
  exports: [MessageService, MessageServiceContract, SubagentExecutorService, ToolApprovalService],
})
export class MessagesModule {}
