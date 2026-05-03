import { Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import { AgencyWorkspaceTools } from './providers/agency-workspace-tools.provider';
import { AgentWorkspaceTools } from './providers/agent-workspace-tools.provider';
import { CommandWorkspaceTools } from './providers/command-workspace-tools.provider';
import { McpWorkspaceTools } from './providers/mcp-workspace-tools.provider';
import { ProjectWorkspaceTools } from './providers/project-workspace-tools.provider';
import { SkillWorkspaceTools } from './providers/skill-workspace-tools.provider';
import { StepWorkspaceTools } from './providers/step-workspace-tools.provider';
import { TaskWorkspaceTools } from './providers/task-workspace-tools.provider';
import { TriggerWorkspaceTools } from './providers/trigger-workspace-tools.provider';
import { WorkspaceSeedTools } from './providers/workspace-seed-tools.provider';

@Injectable()
export class WorkspaceToolsProvider implements OnApplicationBootstrap {
  constructor(
    private readonly agencyTools: AgencyWorkspaceTools,
    private readonly agentTools: AgentWorkspaceTools,
    private readonly projectTools: ProjectWorkspaceTools,
    private readonly stepTools: StepWorkspaceTools,
    private readonly commandTools: CommandWorkspaceTools,
    private readonly skillTools: SkillWorkspaceTools,
    private readonly mcpTools: McpWorkspaceTools,
    private readonly triggerTools: TriggerWorkspaceTools,
    private readonly taskTools: TaskWorkspaceTools,
    private readonly seedTools: WorkspaceSeedTools,
  ) {}

  async onApplicationBootstrap() {
    this.agencyTools.registerAll();
    this.agentTools.registerAll();
    this.projectTools.registerAll();
    this.stepTools.registerAll();
    this.commandTools.registerAll();
    this.skillTools.registerAll();
    this.mcpTools.registerAll();
    this.triggerTools.registerAll();
    this.taskTools.registerAll();

    await this.seedTools.seedWorkspaceToolGroups();
  }
}
