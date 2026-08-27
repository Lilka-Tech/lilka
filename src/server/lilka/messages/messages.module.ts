import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AgencyCoreModule } from '@/server/lilka/agencies/agencies-core.module';
import { AgentsModule } from '@/server/lilka/agents/agents.module';
import { ChangeScopesModule } from '@/server/lilka/change-scopes/change-scopes.module';
import { CommandsModule } from '@/server/lilka/commands/commands.module';
import { ConversationChangesModule } from '@/server/lilka/conversation-changes/conversation-changes.module';
import { ConversationsModule } from '@/server/lilka/conversations/conversations.module';
import { ExecutionTracesModule } from '@/server/lilka/execution-traces/execution-traces.module';
import { FilesystemModule } from '@/server/lilka/filesystem/filesystem.module';
import { MemoriesModule } from '@/server/lilka/memories/memories.module';
import { KnowledgeLabsModule } from '@/server/lilka/knowledge-labs/knowledge-labs.module';
import { OAuthConnectionsModule } from '@/server/lilka/oauth-connections/oauth-connections.module';
import { OAuthProviderAdapter } from '@/server/lilka/oauth-connections/outbound/adapters/oauth-provider.adapter';
import { SchedulerModule } from '@/server/lilka/scheduler/scheduler.module';
import { SkillsModule } from '@/server/lilka/skills/skills.module';
import { StepsModule } from '@/server/lilka/steps/steps.module';
import { TaskCommentsModule } from '@/server/lilka/task-comments/task-comments.module';
import { ToolsModule } from '@/server/lilka/tools/tools.module';
import { UserSettingsModule } from '@/server/lilka/user-settings/user-settings.module';
import { WorkspaceLineagesModule } from '@/server/lilka/workspace-lineages/workspace-lineages.module';
import { AiPort, OAUTH_PROVIDER_ADAPTER } from '@/server/shared/modules/ai/ai.port';
import { CustomOpenAiCompatibleProviderFactory } from '@/server/shared/modules/ai/custom-openai.port';
import { ManagedGitPolicyService } from '@/server/shared/services/managed-git-policy.service';
import { AcpStreamPort } from './domain/contracts/acp-stream.port';
import { AgentContract } from './domain/contracts/agent.contract';
import { AiContract } from './domain/contracts/ai.contract';
import { CommandContract } from './domain/contracts/command.contract';
import { ConversationContract } from './domain/contracts/conversation.contract';
import { FileContentContract } from './domain/contracts/file-content.contract';
import { MemoryContextContract } from './domain/contracts/memory-context.contract';
import { KnowledgeContextContract } from './domain/contracts/knowledge-context.contract';
import { ProgressiveInstructionContract } from './domain/contracts/progressive-instruction.contract';
import { SkillContract } from './domain/contracts/skill.contract';
import { StepContextContract } from './domain/contracts/step-context.contract';
import { SubagentExecutorContract } from './domain/contracts/subagent-executor.contract';
import { ToolSetBuilderContract } from './domain/contracts/tool-set-builder.contract';
import { UserSettingsContract } from './domain/contracts/user-settings.contract';
import { ConversationCompactionEntity } from './domain/entities/conversation-compaction.entity';
import { ConversationGenerationRunEntity } from './domain/entities/conversation-generation-run.entity';
import { MessageEntity } from './domain/entities/message.entity';
import { ConversationCompactionRepository } from './domain/repositories/conversation-compaction.repository';
import { ConversationGenerationRunRepository } from './domain/repositories/conversation-generation-run.repository';
import { MessagesRepository } from './domain/repositories/messages.repository';
import { AcpWarmSessionService } from './domain/services/acp-warm-session.service';
import { AgentCapabilityResolverService } from './domain/services/agent-capability-resolver.service';
import { AssistantStreamCollectorService } from './domain/services/assistant-stream-collector.service';
import { ConversationCompactionService } from './domain/services/conversation-compaction.service';
import { ConversationGenerationBootstrapService } from './domain/services/conversation-generation-bootstrap.service';
import { ConversationGenerationRunService } from './domain/services/conversation-generation-run.service';
import { ConversationGenerationSubscribeGuardService } from './domain/services/conversation-generation-subscribe-guard.service';
import { ConversationHistoryWindowService } from './domain/services/conversation-history-window.service';
import { ConversationTitleService } from './domain/services/conversation-title.service';
import { LocalAttachmentResolverService } from './domain/services/local-attachment-resolver.service';
import { MessageQueryService } from './domain/services/message-query.service';
import { MessageStreamService } from './domain/services/message-stream.service';
import { MidGenerationCompactionService } from './domain/services/mid-generation-compaction.service';
import { PromptDirectiveResolverService } from './domain/services/prompt-directive-resolver.service';
import { ToolSetBuilderService } from './domain/services/tool-set-builder.service';
import { UserPromptParserService } from './domain/services/user-prompt-parser.service';
import { GenerateConversationStreamUseCase } from './domain/use-cases/generate-conversation-stream.use-case';
import { GenerateTaskStepMessageUseCase } from './domain/use-cases/generate-task-step-message.use-case';
import { PrepareConversationContextUseCase } from './domain/use-cases/prepare-conversation-context.use-case';
import { UpdateMessageUseCase } from './domain/use-cases/update-message.use-case';
import { MessageRouter } from './inbound/routers/message.router';
import { AcpProcessManager } from './outbound/adapters/acp-process-manager.adapter';
import { AcpStreamAdapter } from './outbound/adapters/acp-stream.adapter';
import { AgentAdapter } from './outbound/adapters/agent.adapter';
import { AiAdapter } from './outbound/adapters/ai.adapter';
import { CommandAdapter } from './outbound/adapters/command.adapter';
import { ConversationAdapter } from './outbound/adapters/conversation.adapter';
import { ConversationCompactionRepositoryAdapter } from './outbound/adapters/conversation-compaction.repository.adapter';
import { ConversationGenerationRunRepositoryAdapter } from './outbound/adapters/conversation-generation-run.repository.adapter';
import { FileContentAdapter } from './outbound/adapters/file-content.adapter';
import { MemoryContextAdapter } from './outbound/adapters/memory-context.adapter';
import { KnowledgeContextAdapter } from './outbound/adapters/knowledge-context.adapter';
import { MessagesRepositoryAdapter } from './outbound/adapters/messages.repository.adapter';
import { ProgressiveInstructionAdapter } from './outbound/adapters/progressive-instruction.adapter';
import { SkillAdapter } from './outbound/adapters/skill.adapter';
import { StepContextAdapter } from './outbound/adapters/step-context.adapter';
import { SubagentExecutorAdapter } from './outbound/adapters/subagent-executor.adapter';
import { ToolSetBuilderAdapter } from './outbound/adapters/tool-set-builder.adapter';
import { UserSettingsAdapter } from './outbound/adapters/user-settings.adapter';
import { AiStreamMapper } from './outbound/mappers/ai-stream.mapper';
import { AiStreamLogRedactorService } from './outbound/services/ai-stream-log-redactor.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([MessageEntity, ConversationCompactionEntity, ConversationGenerationRunEntity]),
    UserSettingsModule,
    ToolsModule,
    AgentsModule,
    AgencyCoreModule,
    CommandsModule,
    SkillsModule,
    FilesystemModule,
    ConversationsModule,
    ConversationChangesModule,
    WorkspaceLineagesModule,
    StepsModule,
    MemoriesModule,
    KnowledgeLabsModule,
    OAuthConnectionsModule,
    SchedulerModule,
    ExecutionTracesModule,
    TaskCommentsModule,
    ChangeScopesModule,
  ],
  providers: [
    AiPort,
    CustomOpenAiCompatibleProviderFactory,
    { provide: OAUTH_PROVIDER_ADAPTER, useClass: OAuthProviderAdapter },
    { provide: MessagesRepository, useClass: MessagesRepositoryAdapter },
    { provide: ConversationCompactionRepository, useClass: ConversationCompactionRepositoryAdapter },
    { provide: ConversationGenerationRunRepository, useClass: ConversationGenerationRunRepositoryAdapter },
    AcpProcessManager,
    ManagedGitPolicyService,
    AcpStreamAdapter,
    { provide: AcpStreamPort, useExisting: AcpStreamAdapter },
    GenerateConversationStreamUseCase,
    GenerateTaskStepMessageUseCase,
    PrepareConversationContextUseCase,
    UpdateMessageUseCase,
    AssistantStreamCollectorService,
    ConversationGenerationRunService,
    ConversationGenerationBootstrapService,
    ConversationGenerationSubscribeGuardService,
    ConversationHistoryWindowService,
    ConversationCompactionService,
    ConversationTitleService,
    MessageQueryService,
    MessageStreamService,
    MidGenerationCompactionService,
    LocalAttachmentResolverService,
    UserPromptParserService,
    PromptDirectiveResolverService,
    ToolSetBuilderService,
    AgentCapabilityResolverService,
    AcpWarmSessionService,
    AiStreamMapper,
    AiStreamLogRedactorService,
    MessageRouter,

    { provide: AiContract, useClass: AiAdapter },
    { provide: AgentContract, useClass: AgentAdapter },
    { provide: ConversationContract, useClass: ConversationAdapter },
    { provide: StepContextContract, useClass: StepContextAdapter },
    { provide: CommandContract, useClass: CommandAdapter },
    { provide: SkillContract, useClass: SkillAdapter },
    { provide: FileContentContract, useClass: FileContentAdapter },
    { provide: MemoryContextContract, useClass: MemoryContextAdapter },
    { provide: KnowledgeContextContract, useClass: KnowledgeContextAdapter },
    { provide: ProgressiveInstructionContract, useClass: ProgressiveInstructionAdapter },
    { provide: UserSettingsContract, useClass: UserSettingsAdapter },
    { provide: ToolSetBuilderContract, useClass: ToolSetBuilderAdapter },
    { provide: SubagentExecutorContract, useClass: SubagentExecutorAdapter },
  ],
  exports: [GenerateTaskStepMessageUseCase, MessageQueryService, ConversationGenerationRunService, AgentCapabilityResolverService, AcpWarmSessionService],
})
export class MessagesModule {}
