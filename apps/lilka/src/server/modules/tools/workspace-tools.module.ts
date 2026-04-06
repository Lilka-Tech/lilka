import { Module } from '@nestjs/common';
import { AgencyModule } from '@/server/modules/agencies/agency.module';
import { AgentsModule } from '@/server/modules/agents/agents.module';
import { StepsModule } from '@/server/modules/steps/steps.module';
import { CommandsModule } from '@/server/modules/commands/commands.module';
import { SkillsModule } from '@/server/modules/skills/skills.module';
import { McpModule } from '@/server/modules/mcp/mcp.module';
import { TriggersModule } from '@/server/modules/triggers/triggers.module';
import { TasksModule } from '@/server/modules/tasks/tasks.module';
import { ToolsModule } from './tools.module';
import { WorkspaceToolsProvider } from './outbound/ports/tools/workspace-tools.provider';

@Module({
  imports: [ToolsModule, AgencyModule, AgentsModule, StepsModule, CommandsModule, SkillsModule, McpModule, TriggersModule, TasksModule],
  providers: [WorkspaceToolsProvider],
})
export class WorkspaceToolsModule {}
