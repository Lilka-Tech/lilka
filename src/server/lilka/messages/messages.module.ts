import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AgentsModule } from '@/server/lilka/agents/agents.module';
import { CommandsModule } from '@/server/lilka/commands/commands.module';
import { ConversationsModule } from '@/server/lilka/conversations/conversations.module';
import { FilesystemModule } from '@/server/lilka/filesystem/filesystem.module';
import { SkillsModule } from '@/server/lilka/skills/skills.module';
import { StepsModule } from '@/server/lilka/steps/steps.module';
import { ToolsModule } from '@/server/lilka/tools/tools.module';
import { UserSettingsModule } from '@/server/lilka/user-settings/user-settings.module';
import { AiPort } from '@/server/shared/modules/ai/ai.port';
import { CustomOpenAiCompatibleProviderFactory } from '@/server/shared/modules/ai/custom-openai.port';
import { AgentContract } from './domain/contracts/agent.contract';
import { AiContract } from './domain/contracts/ai.contract';
import { CommandContract } from './domain/contracts/command.contract';
import { ConversationContract } from './domain/contracts/conversation.contract';
import { FileContentContract } from './domain/contracts/file-content.contract';
import { ProgressiveInstructionContract } from './domain/contracts/progressive-instruction.contract';
import { SkillContract } from './domain/contracts/skill.contract';
import { StepContextContract } from './domain/contracts/step-context.contract';
import { SubagentExecutorContract } from './domain/contracts/subagent-executor.contract';
import { ToolSetBuilderContract } from './domain/contracts/tool-set-builder.contract';
import { UserSettingsContract } from './domain/contracts/user-settings.contract';
import { MessageEntity } from './domain/entities/message.entity';
import { MessagesRepository } from './domain/repositories/messages.repository';
import { LocalAttachmentResolverService } from './domain/services/local-attachment-resolver.service';
import { AssistantStreamCollectorService } from './domain/services/assistant-stream-collector.service';
import { MessageStreamService } from './domain/services/message-stream.service';
import { PromptDirectiveResolverService } from './domain/services/prompt-directive-resolver.service';
import { ToolSetBuilderService } from './domain/services/tool-set-builder.service';
import { UserPromptParserService } from './domain/services/user-prompt-parser.service';
import { GenerateConversationStreamUseCase } from './domain/use-cases/generate-conversation-stream.use-case';
import { GenerateConversationTitleUseCase } from './domain/use-cases/generate-conversation-title.use-case';
import { GenerateTaskStepMessageUseCase } from './domain/use-cases/generate-task-step-message.use-case';
import { GetMessagesByTaskUseCase } from './domain/use-cases/get-messages-by-task.use-case';
import { SubscribeTaskMessagesUseCase } from './domain/use-cases/subscribe-task-messages.use-case';
import { UpdateMessageUseCase } from './domain/use-cases/update-message.use-case';
import { MessageRouter } from './inbound/routers/message.router';
import { AgentAdapter } from './outbound/adapters/agent.adapter';
import { AiAdapter } from './outbound/adapters/ai.adapter';
import { CommandAdapter } from './outbound/adapters/command.adapter';
import { ConversationAdapter } from './outbound/adapters/conversation.adapter';
import { FileContentAdapter } from './outbound/adapters/file-content.adapter';
import { ProgressiveInstructionAdapter } from './outbound/adapters/progressive-instruction.adapter';
import { SkillAdapter } from './outbound/adapters/skill.adapter';
import { StepContextAdapter } from './outbound/adapters/step-context.adapter';
import { SubagentExecutorAdapter } from './outbound/adapters/subagent-executor.adapter';
import { ToolSetBuilderAdapter } from './outbound/adapters/tool-set-builder.adapter';
import { UserSettingsAdapter } from './outbound/adapters/user-settings.adapter';

@Module({
  imports: [
    TypeOrmModule.forFeature([MessageEntity]),
    UserSettingsModule,
    ToolsModule,
    AgentsModule,
    CommandsModule,
    SkillsModule,
    FilesystemModule,
    ConversationsModule,
    StepsModule,
  ],
  providers: [
    AiPort,
    CustomOpenAiCompatibleProviderFactory,
    MessagesRepository,
    GenerateConversationStreamUseCase,
    GenerateConversationTitleUseCase,
    GenerateTaskStepMessageUseCase,
    SubscribeTaskMessagesUseCase,
    UpdateMessageUseCase,
    GetMessagesByTaskUseCase,
    MessageStreamService,
    AssistantStreamCollectorService,
    LocalAttachmentResolverService,
    UserPromptParserService,
    PromptDirectiveResolverService,
    ToolSetBuilderService,
    MessageRouter,

    { provide: AiContract, useClass: AiAdapter },
    { provide: AgentContract, useClass: AgentAdapter },
    { provide: ConversationContract, useClass: ConversationAdapter },
    { provide: StepContextContract, useClass: StepContextAdapter },
    { provide: CommandContract, useClass: CommandAdapter },
    { provide: SkillContract, useClass: SkillAdapter },
    { provide: FileContentContract, useClass: FileContentAdapter },
    { provide: ProgressiveInstructionContract, useClass: ProgressiveInstructionAdapter },
    { provide: UserSettingsContract, useClass: UserSettingsAdapter },
    { provide: ToolSetBuilderContract, useClass: ToolSetBuilderAdapter },
    { provide: SubagentExecutorContract, useClass: SubagentExecutorAdapter },
  ],
  exports: [
    GenerateConversationStreamUseCase,
    GenerateConversationTitleUseCase,
    GenerateTaskStepMessageUseCase,
    SubscribeTaskMessagesUseCase,
    UpdateMessageUseCase,
    GetMessagesByTaskUseCase,
    SubagentExecutorContract,
  ],
})
export class MessagesModule {}
