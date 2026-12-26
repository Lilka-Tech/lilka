// nestjs-doctor-ignore-file architecture/no-circular-module-deps
import { forwardRef, Module } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { getRepositoryToken, TypeOrmModule } from '@nestjs/typeorm';
import { DataSource, type Repository } from 'typeorm';
import { AcpProviderEntity } from '@/server/lilka/acps/domain/entities/acp-provider.entity';
import { AgencyCoreModule } from '@/server/lilka/agencies/agencies-core.module';
import { AgentsModule } from '@/server/lilka/agents/agents.module';
import { CommandsModule } from '@/server/lilka/commands/commands.module';
import { ConversationsModule } from '@/server/lilka/conversations/conversations.module';
import { ExplorationModule } from '@/server/lilka/exploration/exploration.module';
import { FilesystemModule } from '@/server/lilka/filesystem/filesystem.module';
import { GoalCommandService } from '@/server/lilka/goals/domain/services/goal-command.service';
import { GoalFileService } from '@/server/lilka/goals/domain/services/goal-file.service';
import { PortableFilesystem } from '@/server/lilka/harness/portable/portable-filesystem.service';
import { PortableRootResolver } from '@/server/lilka/harness/portable/portable-root-resolver.service';
import { ScopedLifecycleSink } from '@/server/lilka/hooks/application/runtime/scoped-lifecycle-sink';
import { SessionReadCache } from '@/server/lilka/hooks/application/runtime/session-read-cache';
import { DotAgentsTsHookExecutorService } from '@/server/lilka/hooks/application/services/dotagents-ts-hook-executor.service';
import { IdleSkillReviewService } from '@/server/lilka/hooks/domain/services/idle-skill-review.service';
import { ProjectHookDefaultsService } from '@/server/lilka/hooks/domain/services/project-hook-defaults.service';
import { HooksModule } from '@/server/lilka/hooks/hooks.module';
import { KnowledgeLabsModule } from '@/server/lilka/knowledge-labs/knowledge-labs.module';
import { MemoriesModule } from '@/server/lilka/memories/memories.module';
import { A2uiActionAuthorizationService } from '@/server/lilka/messages/domain/services/a2ui-action-authorization.service';
import { A2uiMessageValidationService } from '@/server/lilka/messages/domain/services/a2ui-message-validation.service';
import { SubmitA2uiActionUseCase } from '@/server/lilka/messages/domain/use-cases/submit-a2ui-action.use-case';
import { ModelEnginesModule } from '@/server/lilka/models/model-engines.module';
import { ModelsModule } from '@/server/lilka/models/models.module';
import { OAuthConnectionsModule } from '@/server/lilka/oauth-connections/oauth-connections.module';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { ProjectRepository } from '@/server/lilka/projects/domain/repositories/project.repository';
import { ProjectRepositoryAdapter } from '@/server/lilka/projects/outbound/adapters/project.repository.adapter';
import { ProjectsModule } from '@/server/lilka/projects/projects.module';
import { SchedulerModule } from '@/server/lilka/scheduler/scheduler.module';
import { SkillsModule } from '@/server/lilka/skills/skills.module';
import { StepsModule } from '@/server/lilka/steps/steps.module';
import { TaskCommentsModule } from '@/server/lilka/task-comments/task-comments.module';
import { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';
import { DotAgentsCapabilityService } from '@/server/lilka/tools/application/services/dotagents-capability.service';
import { ToolsModule } from '@/server/lilka/tools/tools.module';
import { UserSettingsModule } from '@/server/lilka/user-settings/user-settings.module';
import { WorkspaceCommandSafetyService } from '@/server/shared/services/workspace-command-safety.service';
import { AcpProcessManagerContract } from './domain/contracts/acp-process-manager.contract';
import { AcpStreamPort } from './domain/contracts/acp-stream.port';
import { AdvisorExecutorContract } from './domain/contracts/advisor-executor.contract';
import { AgentContract } from './domain/contracts/agent.contract';
import { AiContract } from './domain/contracts/ai.contract';
import { CognitiveContextSelectionContract } from './domain/contracts/cognitive-context-selection.contract';
import { CommandContract } from './domain/contracts/command.contract';
import { ConversationContract } from './domain/contracts/conversation.contract';
import { ConversationContextHookContract } from './domain/contracts/conversation-context-hook.contract';
import { ConversationProjectLookupContract } from './domain/contracts/conversation-project-lookup.contract';
import { DecisionExplorationStreamPort } from './domain/contracts/decision-exploration-stream.port';
import { FileContentContract } from './domain/contracts/file-content.contract';
import { KnowledgeContextContract } from './domain/contracts/knowledge-context.contract';
import { MemoryContextContract } from './domain/contracts/memory-context.contract';
import { ProgressiveInstructionContract } from './domain/contracts/progressive-instruction.contract';
import { SkillContract } from './domain/contracts/skill.contract';
import { StepContextContract } from './domain/contracts/step-context.contract';
import { SubagentExecutorContract } from './domain/contracts/subagent-executor.contract';
import { SubagentMessageDispatcherContract } from './domain/contracts/subagent-message-dispatcher.contract';
import { ToolSetBuilderContract } from './domain/contracts/tool-set-builder.contract';
import { UserSettingsContract } from './domain/contracts/user-settings.contract';
import { ConversationCompactionEntity } from './domain/entities/conversation-compaction.entity';
import { ConversationGenerationRunEntity } from './domain/entities/conversation-generation-run.entity';
import { MessageEntity } from './domain/entities/message.entity';
import { ConversationCompactionRepository } from './domain/repositories/conversation-compaction.repository';
import { ConversationGenerationRunRepository } from './domain/repositories/conversation-generation-run.repository';
import { MessagesRepository } from './domain/repositories/messages.repository';
import { A2uiResponseStreamService } from './domain/services/a2ui-response-stream.service';
import { AcpTeamCoordinatorService } from './domain/services/acp-team-coordinator.service';
import { AcpUserPromptCoordinator } from './domain/services/acp-user-prompt-coordinator.service';
import { AcpWarmSessionService } from './domain/services/acp-warm-session.service';
import { AgentCapabilityResolverService } from './domain/services/agent-capability-resolver.service';
import { AssistantStreamCollectorService } from './domain/services/assistant-stream-collector.service';
import { ClosedExecutionCheckpointService } from './domain/services/closed-execution-checkpoint.service';
import { ConversationCompactionService } from './domain/services/conversation-compaction.service';
import { ConversationContextHookService, ConversationContextPlanExecutorContract } from './domain/services/conversation-context-hook.service';
import { ConversationGenerationBootstrapService } from './domain/services/conversation-generation-bootstrap.service';
import { ConversationGenerationRunService } from './domain/services/conversation-generation-run.service';
import { ConversationGenerationSubscribeGuardService } from './domain/services/conversation-generation-subscribe-guard.service';
import { ConversationHistoryWindowService } from './domain/services/conversation-history-window.service';
import { ConversationOrphanPrefixRecoveryService } from './domain/services/conversation-orphan-prefix-recovery.service';
import { CrossHarnessDelegationService } from './domain/services/cross-harness-delegation.service';
import { DotAgentsMemoryHookRuntime } from './domain/services/dotagents-memory-hook-runtime.service';
import { ExecutionTargetResolverService } from './domain/services/execution-target-resolver.service';
import { FallbackContinuationService } from './domain/services/fallback-continuation.service';
import { FreeResourceReadinessService } from './domain/services/free-resource-readiness.service';
import { GenerationRunHookDiagnosticsService } from './domain/services/generation-run-hook-diagnostics.service';
import { HistoryPruningProjectionService } from './domain/services/history-pruning-projection.service';
import { HookContentStore } from './domain/services/hook-content-store';
import { JournalTranscriptSourceService } from './domain/services/journal-transcript-source.service';
import { LilkaFreeExecutionService } from './domain/services/lilka-free-execution.service';
import { LocalAttachmentResolverService } from './domain/services/local-attachment-resolver.service';
import { MessageJournalReferenceService } from './domain/services/message-journal-reference.service';
import { MessageQueryService } from './domain/services/message-query.service';
import { MessageStreamService } from './domain/services/message-stream.service';
import { MidGenerationCompactionService } from './domain/services/mid-generation-compaction.service';
import { PersistedSubagentService } from './domain/services/persisted-subagent.service';
import { PromptDirectiveResolverService } from './domain/services/prompt-directive-resolver.service';
import { StableAgentLifecycle, StableLifecycleSink } from './domain/services/stable-agent-lifecycle';
import { StreamIdlePauseTracker } from './domain/services/stream-idle-pause-tracker.service';
import { SubagentDeliveryService } from './domain/services/subagent-delivery.service';
import { SubagentDialogueCoordinator } from './domain/services/subagent-dialogue-coordinator.service';
import { SubagentMessageDispatcherService } from './domain/services/subagent-message-dispatcher.service';
import { ToolSetBuilderService } from './domain/services/tool-set-builder.service';
import { UserPromptParserService } from './domain/services/user-prompt-parser.service';
import { GenerateConversationStreamUseCase } from './domain/use-cases/generate-conversation-stream.use-case';
import { GenerateTaskStepMessageUseCase } from './domain/use-cases/generate-task-step-message.use-case';
import { PrepareConversationContextUseCase } from './domain/use-cases/prepare-conversation-context.use-case';
import { UpdateMessageUseCase } from './domain/use-cases/update-message.use-case';
import { ConversationExportController } from './inbound/routers/conversation-export.controller';
import { MessageRouter } from './inbound/routers/message.router';
import { ContextCheckpointService } from './journal/application/services/context-checkpoint.service';
import { ExecutionJournalService } from './journal/application/services/execution-journal.service';
import { ExecutionJournalRecoveryService } from './journal/application/services/execution-journal-recovery.service';
import { ExecutionTraceService } from './journal/application/services/execution-trace.service';
import { ContextCheckpointEntity } from './journal/domain/entities/context-checkpoint.entity';
import { ContextCheckpointPointerEntity } from './journal/domain/entities/context-checkpoint-pointer.entity';
import { ContextCheckpointSourceEntity } from './journal/domain/entities/context-checkpoint-source.entity';
import { ContextSnapshotEntity } from './journal/domain/entities/context-snapshot.entity';
import { ContextSnapshotBodyEntity } from './journal/domain/entities/context-snapshot-body.entity';
import { ExecutionModelCallEntity } from './journal/domain/entities/execution-model-call.entity';
import { ExecutionTraceEntity } from './journal/domain/entities/execution-trace.entity';
import { ResponsePartBatchEntity } from './journal/domain/entities/response-part-batch.entity';
import { TraceEventEntity } from './journal/domain/entities/trace-event.entity';
import { TraceRedactionService } from './journal/domain/services/trace-redaction.service';
import { ExecutionTraceRouter } from './journal/inbound/routers/execution-trace.router';
import { AcpProcessManager } from './outbound/adapters/acp-process-manager.adapter';
import { AcpStreamAdapter } from './outbound/adapters/acp-stream.adapter';
import { AdvisorExecutorAdapter } from './outbound/adapters/advisor-executor.adapter';
import { AgentAdapter } from './outbound/adapters/agent.adapter';
import { AiAdapter } from './outbound/adapters/ai.adapter';
import { CognitiveContextSelectionService } from './outbound/adapters/cognitive-context-selection.service';
import { CommandAdapter } from './outbound/adapters/command.adapter';
import { ConversationAdapter } from './outbound/adapters/conversation.adapter';
import { ConversationCompactionRepositoryAdapter } from './outbound/adapters/conversation-compaction.repository.adapter';
import { ConversationGenerationRunRepositoryAdapter } from './outbound/adapters/conversation-generation-run.repository.adapter';
import { DecisionExplorationStreamAdapter } from './outbound/adapters/decision-exploration-stream.adapter';
import { DotAgentsMemoryTaskExecutorService } from './outbound/adapters/dotagents-memory-task-executor.service';
import { FileContentAdapter } from './outbound/adapters/file-content.adapter';
import { GitHubCopilotStreamAdapter } from './outbound/adapters/github-copilot-stream.adapter';
import { HookLifecycleActionExecutor } from './outbound/adapters/hook-lifecycle-action.executor';
import { HookLifecycleTraceWriter } from './outbound/adapters/hook-lifecycle-trace.writer';
import { KnowledgeContextAdapter } from './outbound/adapters/knowledge-context.adapter';
import { MemoryContextAdapter } from './outbound/adapters/memory-context.adapter';
import { MessagesRepositoryAdapter } from './outbound/adapters/messages.repository.adapter';
import { ProgressiveInstructionAdapter } from './outbound/adapters/progressive-instruction.adapter';
import { ScopedConversationContextPlanExecutor } from './outbound/adapters/scoped-conversation-context-plan.executor';
import { SkillAdapter } from './outbound/adapters/skill.adapter';
import { StepContextAdapter } from './outbound/adapters/step-context.adapter';
import { SubagentExecutorAdapter } from './outbound/adapters/subagent-executor.adapter';
import { ToolSetBuilderAdapter } from './outbound/adapters/tool-set-builder.adapter';
import { UserSettingsAdapter } from './outbound/adapters/user-settings.adapter';
import { AiStreamMapper } from './outbound/mappers/ai-stream.mapper';
import { AiStreamLogRedactorService } from './outbound/services/ai-stream-log-redactor.service';

@Module({
  controllers: [ConversationExportController],
  imports: [
    TypeOrmModule.forFeature([
      MessageEntity,
      ConversationCompactionEntity,
      ConversationGenerationRunEntity,
      ProjectEntity,
      TaskEntity,
      AcpProviderEntity,
      ContextSnapshotEntity,
      ContextSnapshotBodyEntity,
      ContextCheckpointEntity,
      ContextCheckpointPointerEntity,
      ContextCheckpointSourceEntity,
      ExecutionModelCallEntity,
      ExecutionTraceEntity,
      ResponsePartBatchEntity,
      TraceEventEntity,
    ]),
    UserSettingsModule,
    ToolsModule,
    ExplorationModule,
    forwardRef(() => AgentsModule),
    AgencyCoreModule,
    CommandsModule,
    SkillsModule,
    FilesystemModule,
    forwardRef(() => ConversationsModule),
    StepsModule,
    HooksModule,
    MemoriesModule,
    ModelsModule,
    ModelEnginesModule,
    KnowledgeLabsModule,
    OAuthConnectionsModule,
    SchedulerModule,
    forwardRef(() => TaskCommentsModule),
    forwardRef(() => ProjectsModule),
  ],
  providers: [
    ExecutionTraceRouter,
    ExecutionTraceService,
    ExecutionJournalService,
    ExecutionJournalRecoveryService,
    ContextCheckpointService,
    TraceRedactionService,
    GitHubCopilotStreamAdapter,
    { provide: MessagesRepository, useClass: MessagesRepositoryAdapter },
    {
      provide: ConversationCompactionRepository,
      useClass: ConversationCompactionRepositoryAdapter,
    },
    {
      provide: ConversationGenerationRunRepository,
      useClass: ConversationGenerationRunRepositoryAdapter,
    },
    AcpProcessManager,
    { provide: AcpProcessManagerContract, useExisting: AcpProcessManager },
    LilkaFreeExecutionService,
    FreeResourceReadinessService,
    WorkspaceCommandSafetyService,
    AcpStreamAdapter,
    { provide: AcpStreamPort, useExisting: AcpStreamAdapter },
    DecisionExplorationStreamAdapter,
    { provide: DecisionExplorationStreamPort, useExisting: DecisionExplorationStreamAdapter },
    GenerateConversationStreamUseCase,
    GenerateTaskStepMessageUseCase,
    PrepareConversationContextUseCase,
    HistoryPruningProjectionService,
    HookContentStore,
    ScopedConversationContextPlanExecutor,
    {
      provide: ConversationContextPlanExecutorContract,
      useExisting: ScopedConversationContextPlanExecutor,
    },
    ConversationContextHookService,
    {
      provide: ConversationContextHookContract,
      useExisting: ConversationContextHookService,
    },
    PortableFilesystem,
    PortableRootResolver,
    GoalFileService,
    GoalCommandService,
    HookLifecycleActionExecutor,
    HookLifecycleTraceWriter,
    SessionReadCache,
    DotAgentsMemoryHookRuntime,
    DotAgentsMemoryTaskExecutorService,
    {
      provide: ScopedLifecycleSink,
      useFactory: (
        db: DataSource,
        settings: UserSettingsContract,
        actions: HookLifecycleActionExecutor,
        writer: HookLifecycleTraceWriter,
        migration: ProjectHookDefaultsService,
        runDiagnostics: GenerationRunHookDiagnosticsService,
        idleReviews: IdleSkillReviewService,
        memory: DotAgentsMemoryHookRuntime,
        memoryTasks: DotAgentsMemoryTaskExecutorService,
        tsHooks: DotAgentsTsHookExecutorService,
        contentStore: HookContentStore,
        moduleRef: ModuleRef,
      ) => {
        const PrivilegedHookCaps = new Set(['remote_admin', 'user_hooks']);
        return new ScopedLifecycleSink(
          db,
          async (preferred) => {
            const user = await settings.getOrCreateDefault();
            return preferred ?? user.activeAccountId ?? user.id;
          },
          (action, event, scope, state) => actions.execute(action, event, scope, state),
          (runtimeEvent, boundary) => writer.record(runtimeEvent, boundary),
          (boundary) => writer.flush(boundary),
          (projectId) => migration.ensureProjectDefaults(projectId),
          runDiagnostics,
          idleReviews,
          memory,
          memoryTasks,
          tsHooks,
          (text) => contentStore.put(text),
          (capabilities, event) => {
            const capService = moduleRef.get(DotAgentsCapabilityService, { strict: false });
            if (!capService) return {};
            const filtered = event.projectId ? capabilities.filter((cap) => !PrivilegedHookCaps.has(cap)) : [...capabilities];
            return capService.build(filtered, {
              projectId: event.projectId,
              agentId: event.agentId,
              agentName: event.agentName,
              conversationId: event.conversationId,
              taskId: event.taskId,
              runId: event.runId,
            });
          },
        );
      },
      inject: [
        DataSource,
        UserSettingsContract,
        HookLifecycleActionExecutor,
        HookLifecycleTraceWriter,
        ProjectHookDefaultsService,
        GenerationRunHookDiagnosticsService,
        IdleSkillReviewService,
        DotAgentsMemoryHookRuntime,
        DotAgentsMemoryTaskExecutorService,
        DotAgentsTsHookExecutorService,
        HookContentStore,
        ModuleRef,
      ],
    },
    { provide: StableLifecycleSink, useExisting: ScopedLifecycleSink },
    {
      provide: StableAgentLifecycle,
      useFactory: (sink: StableLifecycleSink) => new StableAgentLifecycle(sink),
      inject: [StableLifecycleSink],
    },
    UpdateMessageUseCase,
    AssistantStreamCollectorService,
    AcpUserPromptCoordinator,
    SubagentDialogueCoordinator,
    SubagentMessageDispatcherService,
    PersistedSubagentService,
    SubagentDeliveryService,
    AcpTeamCoordinatorService,
    {
      provide: SubagentMessageDispatcherContract,
      useExisting: SubagentMessageDispatcherService,
    },
    StreamIdlePauseTracker,
    GenerationRunHookDiagnosticsService,
    FallbackContinuationService,
    ConversationGenerationRunService,
    ClosedExecutionCheckpointService,
    {
      provide: ConversationProjectLookupContract,
      useFactory: (projects: Repository<ProjectEntity>) => ({
        findById: (id: string) => projects.findOne({ where: { id } }),
      }),
      inject: [getRepositoryToken(ProjectEntity)],
    },
    { provide: ProjectRepository, useClass: ProjectRepositoryAdapter },
    ConversationOrphanPrefixRecoveryService,
    MessageJournalReferenceService,
    JournalTranscriptSourceService,
    ConversationGenerationBootstrapService,
    ConversationGenerationSubscribeGuardService,
    ConversationHistoryWindowService,
    ConversationCompactionService,
    MessageQueryService,
    MessageStreamService,
    MidGenerationCompactionService,
    LocalAttachmentResolverService,
    UserPromptParserService,
    PromptDirectiveResolverService,
    ExecutionTargetResolverService,
    CrossHarnessDelegationService,
    ToolSetBuilderService,
    AgentCapabilityResolverService,
    AcpWarmSessionService,
    AiStreamMapper,
    AiStreamLogRedactorService,
    A2uiMessageValidationService,
    A2uiActionAuthorizationService,
    A2uiResponseStreamService,
    SubmitA2uiActionUseCase,
    MessageRouter,

    { provide: AiContract, useClass: AiAdapter },
    { provide: AgentContract, useClass: AgentAdapter },
    { provide: ConversationContract, useClass: ConversationAdapter },
    { provide: StepContextContract, useClass: StepContextAdapter },
    { provide: CommandContract, useClass: CommandAdapter },
    { provide: SkillContract, useClass: SkillAdapter },
    { provide: FileContentContract, useClass: FileContentAdapter },
    {
      provide: CognitiveContextSelectionContract,
      useClass: CognitiveContextSelectionService,
    },
    { provide: MemoryContextContract, useClass: MemoryContextAdapter },
    { provide: KnowledgeContextContract, useClass: KnowledgeContextAdapter },
    {
      provide: ProgressiveInstructionContract,
      useClass: ProgressiveInstructionAdapter,
    },
    { provide: UserSettingsContract, useClass: UserSettingsAdapter },
    { provide: ToolSetBuilderContract, useClass: ToolSetBuilderAdapter },
    { provide: SubagentExecutorContract, useClass: SubagentExecutorAdapter },
    { provide: AdvisorExecutorContract, useClass: AdvisorExecutorAdapter },
  ],
  exports: [
    ExecutionTraceService,
    ExecutionJournalService,
    ContextCheckpointService,
    TraceRedactionService,
    ExecutionJournalRecoveryService,
    MessageJournalReferenceService,
    JournalTranscriptSourceService,
    StableAgentLifecycle,
    GenerateTaskStepMessageUseCase,
    MessageQueryService,
    ConversationGenerationRunService,
    AgentCapabilityResolverService,
    AcpWarmSessionService,
    AcpStreamAdapter,
    AcpStreamPort,
    MessagesRepository,
    ExecutionTargetResolverService,
    CrossHarnessDelegationService,
    GoalFileService,
  ],
})
export class MessagesModule {}
