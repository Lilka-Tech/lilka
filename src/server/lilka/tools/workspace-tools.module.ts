import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AcpsModule } from '@/server/lilka/acps/acps.module';
import { AgentCapabilitiesModule } from '@/server/lilka/agents/capabilities/agent-capabilities.module';
import { AgencyModule } from '../agencies/agencies.module';
import { ConversationProcessingService } from '../agencies/application/services/conversation-processing.service';
import { ConversationProcessingRouter } from '../agencies/inbound/routers/conversation-processing.router';
import { ConversationProcessingSeedService } from '../agencies/outbound/seed/conversation-processing.seed';
import { AgentsModule } from '../agents/agents.module';
import { CommandsModule } from '../commands/commands.module';
import { ConversationEntity } from '../conversations/domain/entities/conversation.entity';
import { ExplorationModule } from '../exploration/exploration.module';
import { FilesystemModule } from '../filesystem/filesystem.module';
import { GoalsModule } from '../goals/goals.module';
import { HarnessModule } from '../harness/harness.module';
import { HooksModule } from '../hooks/hooks.module';
import { ImprovementsModule } from '../improvements/improvements.module';
import { KnowledgeLabsModule } from '../knowledge-labs/knowledge-labs.module';
import { LspModule } from '../lsp/lsp.module';
import { McpsModule } from '../mcps/mcps.module';
import { MemoriesModule } from '../memories/memories.module';
import { MessageEntity } from '../messages/domain/entities/message.entity';
import { ModelEnginesModule } from '../models/model-engines.module';
import { ModelsModule } from '../models/models.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { ProjectEntity } from '../projects/domain/entities/project.entity';
import { ProjectsModule } from '../projects/projects.module';
import { ProvidersModule } from '../providers/providers.module';
import { SecretsModule } from '../secrets/secrets.module';
import { SkillsModule } from '../skills/skills.module';
import { StepsModule } from '../steps/steps.module';
import { TaskCommentsModule } from '../task-comments/task-comments.module';
import { TaskEntity } from '../tasks/domain/entities/task.entity';
import { TasksModule } from '../tasks/tasks.module';
import { UserSettingsModule } from '../user-settings/user-settings.module';
import { DotAgentsAgentCapabilityService } from './application/services/dotagents-agent-capability.service';
import { DotAgentsCapabilityService } from './application/services/dotagents-capability.service';
import { DotAgentsCodeModeCapabilityService } from './application/services/dotagents-code-mode-capability.service';
import { DotAgentsConversationCapabilityService } from './application/services/dotagents-conversation-capability.service';
import { DotAgentsKnowledgeCapabilityService } from './application/services/dotagents-knowledge-capability.service';
import { DotAgentsSubagentCapabilityService } from './application/services/dotagents-subagent-capability.service';
import { DotAgentsTaskCapabilityService } from './application/services/dotagents-task-capability.service';
import { DotAgentsToolLoaderService } from './application/services/dotagents-tool-loader.service';
import { DefaultLinesSeed } from './outbound/bootstrap/default-lines.seed';
import { ToolBootstrapService } from './outbound/bootstrap/tool-bootstrap.service';
import { ToolGroupsSeed } from './outbound/bootstrap/tool-groups.seed';
import { ToolMetadataSyncSeed } from './outbound/bootstrap/tool-metadata-sync.seed';
import { WorkspaceToolsPermissionsSeed } from './outbound/bootstrap/workspace-tools-permissions.seed';
import { RemoteAdminRouter } from './outbound/remote/remote-admin.router';
import { RemoteAdministrationService } from './outbound/remote/remote-administration.service';
import { LilkaToolsOrchestrator } from './outbound/tools/lilka-orchestrator';
import { DecisionExplorationToolsProvider } from './outbound/tools/system/exploration/decision-exploration.tools';
import { WorkspaceToolsMappers } from './outbound/tools/workspace-mappers';
import { ToolsModule } from './tools.module';

@Module({
  imports: [
    SecretsModule,
    AcpsModule,
    HarnessModule,
    ToolsModule,
    ExplorationModule,
    HooksModule,
    FilesystemModule,
    LspModule,
    TypeOrmModule.forFeature([ConversationEntity, MessageEntity, ProjectEntity, TaskEntity]),
    AgencyModule,
    AgentsModule,
    ModelsModule,
    ModelEnginesModule,
    ProvidersModule,
    StepsModule,
    CommandsModule,
    SkillsModule,
    McpsModule,
    MemoriesModule,
    ImprovementsModule,
    KnowledgeLabsModule,
    NotificationsModule,
    GoalsModule,
    TasksModule,
    TaskCommentsModule,
    ProjectsModule,
    AgentCapabilitiesModule,
    UserSettingsModule,
  ],
  providers: [
    RemoteAdministrationService,
    RemoteAdminRouter,
    ConversationProcessingService,
    ConversationProcessingRouter,
    ConversationProcessingSeedService,
    LilkaToolsOrchestrator,
    DecisionExplorationToolsProvider,
    WorkspaceToolsMappers,
    ToolGroupsSeed,
    ToolMetadataSyncSeed,
    DotAgentsAgentCapabilityService,
    DotAgentsCodeModeCapabilityService,
    DotAgentsConversationCapabilityService,
    DotAgentsKnowledgeCapabilityService,
    DotAgentsSubagentCapabilityService,
    DotAgentsTaskCapabilityService,
    DotAgentsCapabilityService,
    DotAgentsToolLoaderService,
    ToolBootstrapService,
    DefaultLinesSeed,
    WorkspaceToolsPermissionsSeed,
  ],
})
export class WorkspaceToolsModule {}
