import { Module } from '@nestjs/common';
import { AgencyModule } from '@/server/modules/lilka/agencies/agency.module';
import { AgentsModule } from '@/server/modules/lilka/agents/agents.module';
import { StepsModule } from '@/server/modules/lilka/steps/steps.module';
import { CommandsModule } from '@/server/modules/lilka/commands/commands.module';
import { SkillsModule } from '@/server/modules/lilka/skills/skills.module';
import { McpModule } from '@/server/modules/lilka/mcp/mcp.module';
import { TriggersModule } from '@/server/modules/lilka/triggers/triggers.module';
import { TasksModule } from '@/server/modules/lilka/tasks/tasks.module';
import { ToolsModule } from './tools.module';
import { WorkspaceToolsProvider } from './outbound/seed/tools/lilka-workspace-tools/workspace-tools.provider';
import { AgencyWorkspaceTools } from './outbound/seed/tools/lilka-workspace-tools/providers/agency-workspace-tools.provider';
import { AgentWorkspaceTools } from './outbound/seed/tools/lilka-workspace-tools/providers/agent-workspace-tools.provider';
import { StepWorkspaceTools } from './outbound/seed/tools/lilka-workspace-tools/providers/step-workspace-tools.provider';
import { CommandWorkspaceTools } from './outbound/seed/tools/lilka-workspace-tools/providers/command-workspace-tools.provider';
import { SkillWorkspaceTools } from './outbound/seed/tools/lilka-workspace-tools/providers/skill-workspace-tools.provider';
import { McpWorkspaceTools } from './outbound/seed/tools/lilka-workspace-tools/providers/mcp-workspace-tools.provider';
import { TriggerWorkspaceTools } from './outbound/seed/tools/lilka-workspace-tools/providers/trigger-workspace-tools.provider';
import { TaskWorkspaceTools } from './outbound/seed/tools/lilka-workspace-tools/providers/task-workspace-tools.provider';
import { WorkspaceSeedTools } from './outbound/seed/tools/lilka-workspace-tools/providers/workspace-seed-tools.provider';

@Module({
  imports: [ToolsModule, AgencyModule, AgentsModule, StepsModule, CommandsModule, SkillsModule, McpModule, TriggersModule, TasksModule],
  providers: [
    WorkspaceToolsProvider,
    AgencyWorkspaceTools,
    AgentWorkspaceTools,
    StepWorkspaceTools,
    CommandWorkspaceTools,
    SkillWorkspaceTools,
    McpWorkspaceTools,
    TriggerWorkspaceTools,
    TaskWorkspaceTools,
    WorkspaceSeedTools,
  ],
})
export class WorkspaceToolsModule {}
