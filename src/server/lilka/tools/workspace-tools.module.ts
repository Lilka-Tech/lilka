import { Module } from '@nestjs/common';
import { AgencyModule } from '@/server/lilka/agencies/agencies.module';
import { AgentsModule } from '@/server/lilka/agents/agents.module';
import { CommandsModule } from '@/server/lilka/commands/commands.module';
import { McpsModule } from '@/server/lilka/mcps/mcps.module';
import { ProjectsModule } from '@/server/lilka/projects/projects.module';
import { SkillsModule } from '@/server/lilka/skills/skills.module';
import { StepsModule } from '@/server/lilka/steps/steps.module';
import { TasksModule } from '@/server/lilka/tasks/tasks.module';
import { ToolCallPermissionsModule } from '@/server/lilka/tool-call-permissions/tool-call-permissions.module';
import { TriggersModule } from '@/server/lilka/triggers/triggers.module';
import { AgencyWorkspaceTools } from './outbound/registry/tools/lilka-workspace-tools/providers/agency-workspace-tools.provider';
import { AgentWorkspaceTools } from './outbound/registry/tools/lilka-workspace-tools/providers/agent-workspace-tools.provider';
import { CommandWorkspaceTools } from './outbound/registry/tools/lilka-workspace-tools/providers/command-workspace-tools.provider';
import { McpWorkspaceTools } from './outbound/registry/tools/lilka-workspace-tools/providers/mcp-workspace-tools.provider';
import { ProjectWorkspaceTools } from './outbound/registry/tools/lilka-workspace-tools/providers/project-workspace-tools.provider';
import { SkillWorkspaceTools } from './outbound/registry/tools/lilka-workspace-tools/providers/skill-workspace-tools.provider';
import { StepWorkspaceTools } from './outbound/registry/tools/lilka-workspace-tools/providers/step-workspace-tools.provider';
import { TaskWorkspaceTools } from './outbound/registry/tools/lilka-workspace-tools/providers/task-workspace-tools.provider';
import { TriggerWorkspaceTools } from './outbound/registry/tools/lilka-workspace-tools/providers/trigger-workspace-tools.provider';
import { WorkspaceSeedTools } from './outbound/registry/tools/lilka-workspace-tools/providers/workspace-seed-tools.provider';
import { WorkspaceToolsMappers } from './outbound/registry/tools/lilka-workspace-tools/workspace-tools.mappers';
import { WorkspaceToolsProvider } from './outbound/registry/tools/lilka-workspace-tools/workspace-tools.provider';
import { WorkspaceToolsPermissionsSeed } from './outbound/seed/workspace-tools-permissions.seed';
import { ToolsModule } from './tools.module';

/**
 * WorkspaceToolsModule is an intentional coupling hub / aggregator. Each of
 * the imported domain modules contributes a CRUD tool provider that turns
 * its services into LLM-callable workspace tools. Because every provider
 * depends on its own domain module, the aggregator must import them all.
 *
 * Accepted architectural exception (re-evaluated iter 9, 2026-04-10):
 * The 8 `*-workspace-tools.provider.ts` files under
 * `outbound/registry/tools/lilka-workspace-tools/providers/` import 11
 * cross-module domain services directly instead of going through the
 * contract+adapter pattern that the rest of the codebase uses for inter-
 * module coupling. Converting them was considered and rejected because:
 *
 *   1. Blast radius exceeds the >10-file skip threshold — the refactor
 *      would create 8 new contracts, 8 new adapters, edit all 8 providers
 *      and this module (~25 files) for zero runtime decoupling.
 *   2. Indirection without decoupling — the aggregator would still need
 *      to import every domain module below to bind its adapter. A contract
 *      only helps when the consumer can plausibly not know about the
 *      producer, but this module exists specifically to know about them all.
 *   3. The providers are thin shells (5–50 lines each) that map LLM tool
 *      arguments to existing service calls; they carry no domain logic
 *      of their own that would benefit from being tested against a
 *      contract fake.
 *
 * See `docs/steering/compliance-audit.md` §"Residual work" for the audit
 * entry tracking this exception.
 */
@Module({
  imports: [
    ToolsModule,
    AgencyModule,
    AgentsModule,
    StepsModule,
    CommandsModule,
    SkillsModule,
    McpsModule,
    TriggersModule,
    TasksModule,
    ProjectsModule,
    ToolCallPermissionsModule,
  ],
  providers: [
    WorkspaceToolsProvider,
    AgencyWorkspaceTools,
    AgentWorkspaceTools,
    ProjectWorkspaceTools,
    StepWorkspaceTools,
    CommandWorkspaceTools,
    SkillWorkspaceTools,
    McpWorkspaceTools,
    TriggerWorkspaceTools,
    TaskWorkspaceTools,
    WorkspaceSeedTools,
    WorkspaceToolsMappers,
    WorkspaceToolsPermissionsSeed,
  ],
})
export class WorkspaceToolsModule {}
