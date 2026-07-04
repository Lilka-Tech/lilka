import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AgencyModule } from '../agencies/agencies.module';
import { AgentsModule } from '../agents/agents.module';
import { CommandsModule } from '../commands/commands.module';
import { ConversationEntity } from '../conversations/domain/entities/conversation.entity';
import { GoalsModule } from '../goals/goals.module';
import { ImprovementsModule } from '../improvements/improvements.module';
import { McpsModule } from '../mcps/mcps.module';
import { MemoriesModule } from '../memories/memories.module';
import { MessageEntity } from '../messages/domain/entities/message.entity';
import { ModelsModule } from '../models/models.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { ProjectsModule } from '../projects/projects.module';
import { SkillsModule } from '../skills/skills.module';
import { StepsModule } from '../steps/steps.module';
import { TasksModule } from '../tasks/tasks.module';
import { ToolCallPermissionsModule } from '../tool-call-permissions/tool-call-permissions.module';
import { TriggersModule } from '../triggers/triggers.module';
import { ToolBootstrapService } from './outbound/bootstrap/tool-bootstrap.service';
import { ToolGroupsSeed } from './outbound/bootstrap/tool-groups.seed';
import { ToolMetadataSyncSeed } from './outbound/bootstrap/tool-metadata-sync.seed';
import { WorkspaceToolsPermissionsSeed } from './outbound/bootstrap/workspace-tools-permissions.seed';
import { AgencyTools } from './outbound/tools/lilka/agency.tools';
import { AgentTools } from './outbound/tools/lilka/agent.tools';
import { CommandTools } from './outbound/tools/lilka/command.tools';
import { ConversationTools } from './outbound/tools/lilka/conversation.tools';
import { GoalTools } from './outbound/tools/lilka/goal.tools';
import { ImprovementTools } from './outbound/tools/lilka/improvement.tools';
import { McpTools } from './outbound/tools/lilka/mcp.tools';
import { MemoryTools } from './outbound/tools/lilka/memory.tools';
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
    TypeOrmModule.forFeature([ConversationEntity, MessageEntity]),
    AgencyModule,
    AgentsModule,
    ModelsModule,
    StepsModule,
    CommandsModule,
    SkillsModule,
    McpsModule,
    MemoriesModule,
    GoalsModule,
    ImprovementsModule,
    NotificationsModule,
    TriggersModule,
    TasksModule,
    ProjectsModule,
    ToolCallPermissionsModule,
  ],
  providers: [
    LilkaToolsOrchestrator,
    AgencyTools,
    AgentTools,
    ModelTools,
    ProjectTools,
    StepTools,
    CommandTools,
    SkillTools,
    McpTools,
    MemoryTools,
    NotificationTools,
    TriggerTools,
    ScheduleTools,
    TaskTools,
    ConversationTools,
    GoalTools,
    ImprovementTools,
    ValidationTools,
    WorkspaceToolsMappers,
    ToolGroupsSeed,
    ToolMetadataSyncSeed,
    ToolBootstrapService,
    WorkspaceToolsPermissionsSeed,
  ],
})
export class WorkspaceToolsModule {}
