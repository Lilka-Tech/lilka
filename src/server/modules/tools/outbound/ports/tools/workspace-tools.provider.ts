import { Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import { AgencyService } from '@/server/modules/agencies/domain/services/agency.service';
import { AgentService } from '@/server/modules/agents/domain/services/agent.service';
import { StepService } from '@/server/modules/steps/domain/services/step.service';
import { CommandService } from '@/server/modules/commands/domain/services/command.service';
import { ToolService } from '@/server/modules/tools/domain/services/tool.service';
import { ToolGroupService } from '@/server/modules/tools/domain/services/tool-group.service';
import { ToolRegistry } from '../tool.registry';
import { WorkspaceToolSchemas } from './workspace.tools';
import {
  mapAgencySummary,
  mapAgentSummary,
  mapStepSummary,
} from './workspace-tools.mappers';

type ToolArgs = Record<string, unknown>;
type ToolResult = unknown;

@Injectable()
export class WorkspaceToolsProvider implements OnApplicationBootstrap {
  constructor(
    private readonly toolRegistry: ToolRegistry,
    private readonly agencyService: AgencyService,
    private readonly agentService: AgentService,
    private readonly stepService: StepService,
    private readonly commandService: CommandService,
    private readonly toolService: ToolService,
    private readonly toolGroupService: ToolGroupService,
  ) {}

  async onApplicationBootstrap() {
    this.registerAllTools(this.agencyService, this.agentService, this.stepService, this.commandService);
    await this.seedWorkspaceToolGroups();
  }

  private registerAllTools(
    agencyService: AgencyService,
    agentService: AgentService,
    stepService: StepService,
    commandService: CommandService,
  ): void {
    this.registerAgencyTools(agencyService);
    this.registerAgentTools(agentService);
    this.registerStepTools(stepService);
    this.registerCommandTools(commandService);
  }

  // ── Agency Tools ──────────────────────────────────────────────────────

  private registerAgencyTools(agencyService: AgencyService): void {
    this.register('list_agencies', async () => {
      const agencies = await agencyService.queryAgencies();
      return agencies.map(mapAgencySummary);
    });

    this.register('create_agency', async ({ name, description, outputPath }: { name: string; description: string; outputPath?: string }) => {
      const agency = await agencyService.createAgency({
        name,
        description,
        outputPath: outputPath || './output',
        outputFormat: 'md',
        enableDirectChat: false,
      });
      return { success: true, entity: 'agency', action: 'created', id: agency.id, name: agency.name, navigateTo: { panel: 'AGENCY_DETAIL', agencyId: agency.id } };
    });

    this.register('update_agency', async ({ id, name, description }: { id: string; name?: string; description?: string }) => {
      const agency = await agencyService.updateAgency({ id, name, description });
      return { success: true, entity: 'agency', action: 'updated', id: agency?.id, name: agency?.name, navigateTo: { panel: 'AGENCY_DETAIL', agencyId: id } };
    });

    this.register('delete_agency', async ({ id }: { id: string }) => {
      const agency = await agencyService.queryAgencyById(id);
      await agencyService.deleteAgency(id);
      return { success: true, entity: 'agency', action: 'deleted', id, name: agency?.name };
    });
  }

  // ── Agent Tools ───────────────────────────────────────────────────────

  private registerAgentTools(agentService: AgentService): void {
    this.register('list_agents', async () => {
      const agents = await agentService.queryAgents();
      return agents.map(mapAgentSummary);
    });

    this.register('create_agent', async ({ name, description, systemPrompt }: { name: string; description: string; systemPrompt?: string }) => {
      const agent = await agentService.createAgent({ name, description, systemPrompt: systemPrompt || '' });
      return { success: true, entity: 'agent', action: 'created', id: agent.id, name: agent.name, navigateTo: { panel: 'AGENT_DETAIL', agentId: agent.id } };
    });

    this.register('update_agent', async ({ id, name, description, systemPrompt }: { id: string; name?: string; description?: string; systemPrompt?: string }) => {
      const agent = await agentService.updateAgent({ id, name, description, systemPrompt });
      return { success: true, entity: 'agent', action: 'updated', id: agent?.id, name: agent?.name, navigateTo: { panel: 'AGENT_DETAIL', agentId: id } };
    });

    this.register('delete_agent', async ({ id }: { id: string }) => {
      const agent = await agentService.queryAgentById(id);
      await agentService.deleteAgent(id);
      return { success: true, entity: 'agent', action: 'deleted', id, name: agent?.name };
    });
  }

  // ── Step Tools ────────────────────────────────────────────────────────

  private registerStepTools(stepService: StepService): void {
    this.register('list_steps', async ({ agencyId }: { agencyId: string }) => {
      const steps = await stepService.queryStepsByAgency(agencyId);
      return steps.map(mapStepSummary);
    });

    this.register('create_step', async ({ agencyId, name, order, agentId, description }: { agencyId: string; name: string; order?: number; agentId?: string; description?: string }) => {
      const step = await stepService.createStep({ agencyId, name, order, agentId, description });
      return { success: true, entity: 'step', action: 'created', id: step.id, name: step.name, navigateTo: { panel: 'AGENCY_DETAIL', agencyId } };
    });

    this.register('add_parallel_step', async ({ agencyId, parentStepId, name }: { agencyId: string; parentStepId: string; name: string }) => {
      const step = await stepService.createStep({ agencyId, name, parentId: parentStepId });
      return { success: true, entity: 'step', action: 'created', id: step.id, name: step.name, navigateTo: { panel: 'AGENCY_DETAIL', agencyId } };
    });

    this.register('set_step_sub_agency', async ({ stepId, subAgencyId }: { stepId: string; subAgencyId: string }) => {
      const step = await stepService.updateStep({ id: stepId, subAgencyId });
      return { success: true, entity: 'step', action: 'updated', id: step?.id, name: step?.name };
    });

    this.register('update_step', async ({ id, name, description, agentId, subAgencyId, numberOfReexecutions }: { id: string; name?: string; description?: string; agentId?: string; subAgencyId?: string | null; numberOfReexecutions?: number }) => {
      const step = await stepService.updateStep({ id, name, description, agentId, subAgencyId, numberOfReexecutions });
      return { success: true, entity: 'step', action: 'updated', id: step?.id, name: step?.name };
    });

    this.register('delete_step', async ({ id }: { id: string }) => {
      const step = await stepService.queryStepById(id);
      await stepService.deleteStep(id);
      return { success: true, entity: 'step', action: 'deleted', id, name: step?.name };
    });
  }

  // ── Command Tools ─────────────────────────────────────────────────────

  private registerCommandTools(commandService: CommandService): void {
    this.register('create_command', async ({ name, description, agentId, inputTemplate }: { name: string; description: string; agentId: string; inputTemplate?: string }) => {
      const command = await commandService.createCommand({ name, description, agentId, inputTemplate });
      return { success: true, entity: 'command', action: 'created', id: command.id, name: command.name, navigateTo: { panel: 'COMMANDS_DASHBOARD' } };
    });
  }

  // ── Seed ──────────────────────────────────────────────────────────────

  private async seedWorkspaceToolGroups(): Promise<void> {
    const group = await this.toolGroupService.findBySlug('workspace');
    if (!group) return;

    for (const [toolName, schema] of Object.entries(WorkspaceToolSchemas)) {
      const existing = await this.toolService.queryTools({ name: toolName });
      if (existing.length === 0) {
        await this.toolService.createTool({
          name: toolName,
          description: schema.description,
          parametersSchema: schema.parametersSchema,
          source: 'internal',
          groupId: group.id,
        });
      } else if (!existing[0].groupId) {
        await this.toolService.updateTool(existing[0].id, { groupId: group.id });
      }
    }
  }

  // ── Helper ────────────────────────────────────────────────────────────

  private register<TArgs extends ToolArgs>(name: string, execute: (args: TArgs) => Promise<ToolResult>): void {
    const schema = WorkspaceToolSchemas[name];
    if (!schema) return;
    this.toolRegistry.register(name, { ...schema, execute: execute as (args: ToolArgs) => Promise<ToolResult> });
  }
}
