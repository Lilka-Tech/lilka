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
import { SubagentExecutorContract } from './domain/contracts/subagent-executor.contract';
import { TaskContract } from './domain/contracts/task.contract';
import { ToolDiscoveryContract } from './domain/contracts/tool-discovery.contract';
import { ToolSetBuilderContract } from './domain/contracts/tool-set-builder.contract';
import { UserSettingsContract } from './domain/contracts/user-settings.contract';
import { MessageEntity } from './domain/entities/message.entity';
import { MessagesRepository } from './domain/repositories/messages.repository';
import { MessageService } from './domain/services/message.service';
import { MessageValidationService } from './domain/services/message.validation';
import { MessageHistoryService } from './domain/services/message-history.service';
import { ToolApprovalService } from './domain/services/tool-approval.service';
import { ToolSetBuilderService } from './domain/services/tool-set-builder.service';
import { UserPromptParserService } from './domain/services/user-prompt-parser.service';
import { GenerateStreamUseCase } from './domain/use-cases/generate-stream.use-case';
import { GetMessagesByTaskUseCase } from './domain/use-cases/get-messages-by-task.use-case';
import { UpdateMessageUseCase } from './domain/use-cases/update-message.use-case';
import { MessageRouter } from './inbound/routers/message.router';
import { AgentAdapter } from './outbound/adapters/agent.adapter';
import { AiAdapter } from './outbound/adapters/ai.adapter';
import { ChunkHandlerMapFactory } from './outbound/adapters/chunk-handlers/chunk-handler-map';
import { CommandAdapter } from './outbound/adapters/command.adapter';
import { EventPublisherAdapter } from './outbound/adapters/event-publisher.adapter';
import { SubagentExecutorAdapter } from './outbound/adapters/subagent-executor.adapter';
import { TaskAdapter } from './outbound/adapters/task.adapter';
import { ToolDiscoveryAdapter } from './outbound/adapters/tool-discovery.adapter';
import { ToolSetBuilderAdapter } from './outbound/adapters/tool-set-builder.adapter';
import { UserSettingsAdapter } from './outbound/adapters/user-settings.adapter';
import { MessageSentListener } from './outbound/listeners/message-sent.listener';
import { AiSdkMapper } from './outbound/mappers/ai-sdk.mapper';

@Global()
@Module({
  imports: [TypeOrmModule.forFeature([MessageEntity]), UserSettingsModule, ToolsModule, AgentsModule, CommandsModule, TasksModule],
  providers: [
    AiPort,
    MessagesRepository,
    MessageService,
    GenerateStreamUseCase,
    UpdateMessageUseCase,
    GetMessagesByTaskUseCase,
    MessageHistoryService,
    MessageValidationService,
    AiSdkMapper,
    UserPromptParserService,
    ToolSetBuilderService,
    ToolApprovalService,
    SubagentExecutorAdapter,
    MessageRouter,
    AgentAdapter,
    AiAdapter,
    CommandAdapter,
    TaskAdapter,
    ToolDiscoveryAdapter,
    ToolSetBuilderAdapter,
    UserSettingsAdapter,
    ChunkHandlerMapFactory,
    EventPublisherAdapter,
    MessageSentListener,
    {
      provide: EventPublisherContract,
      useClass: EventPublisherAdapter,
    },
    {
      provide: AiContract,
      useClass: AiAdapter,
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
      provide: TaskContract,
      useClass: TaskAdapter,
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
      provide: ToolSetBuilderContract,
      useClass: ToolSetBuilderAdapter,
    },
    {
      provide: SubagentExecutorContract,
      useClass: SubagentExecutorAdapter,
    },
  ],
  exports: [MessageService, SubagentExecutorContract, ToolApprovalService],
})
export class MessagesModule {}
