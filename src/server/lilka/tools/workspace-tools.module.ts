import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AgencyModule } from '../agencies/agencies.module';
import { ConversationProcessingService } from '../agencies/application/services/conversation-processing.service';
import { ConversationProcessingRouter } from '../agencies/inbound/routers/conversation-processing.router';
import { ConversationProcessingSeedService } from '../agencies/outbound/seed/conversation-processing.seed';
import { ConversationProcessingMigrationSeed } from '../agencies/outbound/seed/conversation-processing-migration.seed';
import { AgentsModule } from '../agents/agents.module';
import { CommandsModule } from '../commands/commands.module';
import { ConversationEntity } from '../conversations/domain/entities/conversation.entity';
import { ImprovementsModule } from '../improvements/improvements.module';
import { KnowledgeLabsModule } from '../knowledge-labs/knowledge-labs.module';
import { McpsModule } from '../mcps/mcps.module';
import { MemoriesModule } from '../memories/memories.module';
import { MessageEntity } from '../messages/domain/entities/message.entity';
import { ModelsModule } from '../models/models.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { ProjectEntity } from '../projects/domain/entities/project.entity';
import { ProjectsModule } from '../projects/projects.module';
import { SkillsModule } from '../skills/skills.module';
import { StepsModule } from '../steps/steps.module';
import { TaskEntity } from '../tasks/domain/entities/task.entity';
import { TasksModule } from '../tasks/tasks.module';
import { ToolCallPermissionsModule } from '../tool-call-permissions/tool-call-permissions.module';
import { UserSettingsModule } from '../user-settings/user-settings.module';
import { ToolBootstrapService } from './outbound/bootstrap/tool-bootstrap.service';
import { ToolGroupsSeed } from './outbound/bootstrap/tool-groups.seed';
import { ToolMetadataSyncSeed } from './outbound/bootstrap/tool-metadata-sync.seed';
import { ToolPermissionAuditSeed } from './outbound/bootstrap/tool-permission-audit.seed';
import { VideoEditorToolsPermissionsSeed } from './outbound/bootstrap/video-editor-tools-permissions.seed';
import { WorkspaceToolsPermissionsSeed } from './outbound/bootstrap/workspace-tools-permissions.seed';
import { AgencyTools } from './outbound/tools/lilka/agency.tools';
import { AgentTools } from './outbound/tools/lilka/agent.tools';
import { AgentMigrationTools } from './outbound/tools/lilka/agent-migration.tools';
import { CommandTools } from './outbound/tools/lilka/command.tools';
import { ConversationTools } from './outbound/tools/lilka/conversation.tools';
import { ConversationProcessingTools } from './outbound/tools/lilka/conversation-processing.tools';
import { ImprovementTools } from './outbound/tools/lilka/improvement.tools';
import { KnowledgeLabTools } from './outbound/tools/lilka/knowledge-lab.tools';
import { McpTools } from './outbound/tools/lilka/mcp.tools';
import { MemoryTools } from './outbound/tools/lilka/memory.tools';
import { MemoryEngineTools } from './outbound/tools/lilka/memory-engine.tools';
import { ModelTools } from './outbound/tools/lilka/model.tools';
import { NotificationTools } from './outbound/tools/lilka/notification.tools';
import { ProjectTools } from './outbound/tools/lilka/project.tools';
import { ScheduleTools } from './outbound/tools/lilka/schedule.tools';
import { SkillTools } from './outbound/tools/lilka/skill.tools';
import { StepTools } from './outbound/tools/lilka/step.tools';
import { TaskTools } from './outbound/tools/lilka/task.tools';
import { TriggerTools } from './outbound/tools/lilka/trigger.tools';
import { ValidationTools } from './outbound/tools/lilka/validation.tools';
import { LilkaToolsOrchestrator } from './outbound/tools/lilka-orchestrator';
import { WorkspaceToolsMappers } from './outbound/tools/workspace-mappers';
import { ToolsModule } from './tools.module';

@Module({
  imports: [
    ToolsModule,
    TypeOrmModule.forFeature([ConversationEntity, MessageEntity, ProjectEntity, TaskEntity]),
    AgencyModule,
    AgentsModule,
    ModelsModule,
    StepsModule,
    CommandsModule,
    SkillsModule,
    McpsModule,
    MemoriesModule,
    ImprovementsModule,
    KnowledgeLabsModule,
    NotificationsModule,
    TasksModule,
    ProjectsModule,
    ToolCallPermissionsModule,
    UserSettingsModule,
  ],
  providers: [
    ConversationProcessingService,
    ConversationProcessingRouter,
    ConversationProcessingMigrationSeed,
    ConversationProcessingSeedService,
    ConversationProcessingTools,
    LilkaToolsOrchestrator,
    AgencyTools,
    AgentMigrationTools,
    AgentTools,
    ModelTools,
    ProjectTools,
    StepTools,
    CommandTools,
    SkillTools,
    McpTools,
    MemoryTools,
    MemoryEngineTools,
    NotificationTools,
    TriggerTools,
    ScheduleTools,
    TaskTools,
    ConversationTools,
    ImprovementTools,
    KnowledgeLabTools,
    ValidationTools,
    WorkspaceToolsMappers,
    ToolGroupsSeed,
    ToolMetadataSyncSeed,
    ToolBootstrapService,
    ToolPermissionAuditSeed,
    WorkspaceToolsPermissionsSeed,
    VideoEditorToolsPermissionsSeed,
  ],
})
export class WorkspaceToolsModule {}
