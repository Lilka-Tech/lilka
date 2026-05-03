import { Global, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AgentsModule } from '@/server/lilka/agents/agents.module';
import { CommandsModule } from '@/server/lilka/commands/commands.module';
import { FilesystemModule } from '@/server/lilka/filesystem/filesystem.module';
import { SkillsModule } from '@/server/lilka/skills/skills.module';
import { ToolsModule } from '@/server/lilka/tools/tools.module';
import { UserSettingsModule } from '@/server/lilka/user-settings/user-settings.module';
import { AiPort } from '@/server/shared/ports/ai.port';
import { TasksModule } from '../tasks/tasks.module';
import { AgentContract } from './domain/contracts/agent.contract';
import { AiContract } from './domain/contracts/ai.contract';
import { CommandContract } from './domain/contracts/command.contract';
import { EventPublisherContract } from './domain/contracts/event-publisher.contract';
import { FileContentContract } from './domain/contracts/file-content.contract';
import { SkillContract } from './domain/contracts/skill.contract';
import { SubagentExecutorContract } from './domain/contracts/subagent-executor.contract';
import { TaskContract } from './domain/contracts/task.contract';
import { ToolSetBuilderContract } from './domain/contracts/tool-set-builder.contract';
import { UserSettingsContract } from './domain/contracts/user-settings.contract';
import { MessageEntity } from './domain/entities/message.entity';
import { MessagesRepository } from './domain/repositories/messages.repository';
import { MessageValidationService } from './domain/services/message.validation';
import { PromptDirectiveResolverService } from './domain/services/prompt-directive-resolver.service';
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
import { FileContentAdapter } from './outbound/adapters/file-content.adapter';
import { SkillAdapter } from './outbound/adapters/skill.adapter';
import { SubagentExecutorAdapter } from './outbound/adapters/subagent-executor.adapter';
import { TaskAdapter } from './outbound/adapters/task.adapter';
import { ToolSetBuilderAdapter } from './outbound/adapters/tool-set-builder.adapter';
import { UserSettingsAdapter } from './outbound/adapters/user-settings.adapter';
import { MessageSentListener } from './outbound/listeners/message-sent.listener';
import { AgentSnapshotMapper } from './outbound/mappers/agent-snapshot.mapper';
import { AiSdkMapper } from './outbound/mappers/ai-sdk.mapper';
import { CommandSnapshotMapper } from './outbound/mappers/command-snapshot.mapper';
import { ModelSnapshotMapper } from './outbound/mappers/model-snapshot.mapper';
import { TaskSnapshotMapper } from './outbound/mappers/task-snapshot.mapper';
import { UserSettingsSnapshotMapper } from './outbound/mappers/user-settings-snapshot.mapper';

@Global()
@Module({
  imports: [
    TypeOrmModule.forFeature([MessageEntity]),
    UserSettingsModule,
    ToolsModule,
    AgentsModule,
    CommandsModule,
    SkillsModule,
    FilesystemModule,
    TasksModule,
  ],
  providers: [
    AiPort,
    MessagesRepository,
    GenerateStreamUseCase,
    UpdateMessageUseCase,
    GetMessagesByTaskUseCase,
    MessageValidationService,
    UserPromptParserService,
    PromptDirectiveResolverService,
    ToolSetBuilderService,
    AiSdkMapper,
    ModelSnapshotMapper,
    AgentSnapshotMapper,
    CommandSnapshotMapper,
    TaskSnapshotMapper,
    UserSettingsSnapshotMapper,
    ChunkHandlerMapFactory,
    MessageRouter,
    MessageSentListener,
    { provide: AiContract, useClass: AiAdapter },
    { provide: AgentContract, useClass: AgentAdapter },
    { provide: CommandContract, useClass: CommandAdapter },
    { provide: SkillContract, useClass: SkillAdapter },
    { provide: FileContentContract, useClass: FileContentAdapter },
    { provide: TaskContract, useClass: TaskAdapter },
    { provide: UserSettingsContract, useClass: UserSettingsAdapter },
    { provide: ToolSetBuilderContract, useClass: ToolSetBuilderAdapter },
    { provide: SubagentExecutorContract, useClass: SubagentExecutorAdapter },
    { provide: EventPublisherContract, useClass: EventPublisherAdapter },
  ],
  exports: [GenerateStreamUseCase, UpdateMessageUseCase, GetMessagesByTaskUseCase, SubagentExecutorContract, AiPort],
})
export class MessagesModule {}
