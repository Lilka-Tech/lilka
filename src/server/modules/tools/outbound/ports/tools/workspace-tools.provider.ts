import { Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import { AgencyService } from '@/server/modules/agencies/domain/services/agency.service';
import { AgentService } from '@/server/modules/agents/domain/services/agent.service';
import { StepService } from '@/server/modules/steps/domain/services/step.service';
import { CommandService } from '@/server/modules/commands/domain/services/command.service';
import { ToolService } from '@/server/modules/tools/domain/services/tool.service';
import { ToolGroupService } from '@/server/modules/tools/domain/services/tool-group.service';
import { SkillService } from '@/server/modules/skills/domain/services/skill.service';
import { SkillGroupService } from '@/server/modules/skills/domain/services/skill-group.service';
import { McpService } from '@/server/modules/mcp/domain/services/mcp.service';
import { McpRegistry } from '@/server/modules/mcp/domain/services/mcp.registry';
import { TriggerService } from '@/server/modules/triggers/domain/services/trigger.service';
import { TaskRepository } from '@/server/modules/tasks/domain/repositories/task.repository';
import { TaskExecutionService } from '@/server/modules/tasks/domain/services/task-execution.service';
import { ToolRegistry } from '../tool.registry';
import { WorkspaceToolSchemas } from './workspace.tools';
import {
  mapAgencySummary,
  mapAgentSummary,
  mapStepSummary,
  mapSkillSummary,
  mapMcpSummary,
  mapTriggerSummary,
  mapTaskSummary,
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
    private readonly skillService: SkillService,
    private readonly skillGroupService: SkillGroupService,
    private readonly mcpService: McpService,
    private readonly mcpRegistry: McpRegistry,
    private readonly triggerService: TriggerService,
    private readonly taskRepository: TaskRepository,
    private readonly taskExecutionService: TaskExecutionService,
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
    this.registerSkillTools(this.skillService, this.skillGroupService);
    this.registerMcpTools(this.mcpService, this.mcpRegistry);
    this.registerTriggerTools(this.triggerService);
    this.registerTaskTools(this.taskRepository, this.taskExecutionService);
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

  // ── Skill Tools ──────────────────────────────────────────────────────

  private registerSkillTools(skillService: SkillService, skillGroupService: SkillGroupService): void {
    this.register('list_skills', async () => {
      const skills = await skillService.findAll();
      return skills.map(mapSkillSummary);
    });

    this.register('list_skill_groups', async () => {
      const groups = await skillGroupService.findAll();
      return groups.map((g) => ({ id: g.id, name: g.name, description: g.description, icon: g.icon }));
    });

    this.register('create_skill', async ({ name, description, groupId }: { name: string; description: string; groupId?: string }) => {
      const skill = await skillService.create({ name, description, groupId });
      return { success: true, entity: 'skill', action: 'created', id: skill?.id, name: skill?.name };
    });

    this.register('update_skill', async ({ id, name, description, groupId }: { id: string; name?: string; description?: string; groupId?: string }) => {
      const skill = await skillService.update({ id, name, description, groupId });
      return { success: true, entity: 'skill', action: 'updated', id: skill?.id, name: skill?.name };
    });

    this.register('delete_skill', async ({ id }: { id: string }) => {
      const skill = await skillService.findById(id);
      await skillService.deleteWithFile(id);
      return { success: true, entity: 'skill', action: 'deleted', id, name: skill?.name };
    });
  }

  // ── MCP Tools ────────────────────────────────────────────────────────

  private registerMcpTools(mcpService: McpService, mcpRegistry: McpRegistry): void {
    this.register('list_mcps', async () => {
      const mcps = await mcpService.queryMcps();
      return mcps.map(mapMcpSummary);
    });

    this.register('create_mcp', async ({ name, transport, command, args, url, envData }: { name: string; transport: 'stdio' | 'sse'; command?: string; args?: string[]; url?: string; envData?: Record<string, string> }) => {
      const mcp = await mcpService.createMcp({ name, transport, command, args, url, envData });
      await mcpRegistry.connectMcp(mcp);
      return { success: true, entity: 'mcp', action: 'created', id: mcp.id, name: mcp.name };
    });

    this.register('update_mcp', async ({ id, name, transport, command, args, url, envData }: { id: string; name?: string; transport?: 'stdio' | 'sse'; command?: string; args?: string[]; url?: string; envData?: Record<string, string> }) => {
      const mcp = await mcpService.updateMcp({ id, name, transport, command, args, url, envData });
      return { success: true, entity: 'mcp', action: 'updated', id: mcp?.id, name: mcp?.name };
    });

    this.register('delete_mcp', async ({ id }: { id: string }) => {
      const mcp = await mcpService.queryMcpById(id);
      mcpRegistry.disconnectMcp(id);
      await mcpService.deleteMcp(id);
      return { success: true, entity: 'mcp', action: 'deleted', id, name: mcp?.name };
    });
  }

  // ── Trigger Tools ────────────────────────────────────────────────────

  private registerTriggerTools(triggerService: TriggerService): void {
    this.register('list_triggers', async () => {
      const triggers = await triggerService.queryTriggers();
      return triggers.map(mapTriggerSummary);
    });

    this.register('create_trigger', async ({ folderPath, agencyId, isActive, watchForAdditions, watchForModifications, filePattern }: { folderPath: string; agencyId: string; isActive?: boolean; watchForAdditions?: boolean; watchForModifications?: boolean; filePattern?: string }) => {
      const trigger = await triggerService.createTrigger({ type: 'file-watch', folderPath, agencyId, isActive: isActive ?? true, watchForAdditions: watchForAdditions ?? true, watchForModifications: watchForModifications ?? false, filePattern });
      return { success: true, entity: 'trigger', action: 'created', id: trigger.id, navigateTo: { panel: 'TRIGGERS_DASHBOARD' } };
    });

    this.register('update_trigger', async ({ id, folderPath, agencyId, isActive, watchForAdditions, watchForModifications, filePattern }: { id: string; folderPath?: string; agencyId?: string; isActive?: boolean; watchForAdditions?: boolean; watchForModifications?: boolean; filePattern?: string }) => {
      const trigger = await triggerService.updateTrigger({ id, folderPath, agencyId, isActive, watchForAdditions, watchForModifications, filePattern });
      return { success: true, entity: 'trigger', action: 'updated', id: trigger?.id, navigateTo: { panel: 'TRIGGERS_DASHBOARD' } };
    });

    this.register('delete_trigger', async ({ id }: { id: string }) => {
      await triggerService.deleteTrigger(id);
      return { success: true, entity: 'trigger', action: 'deleted', id };
    });
  }

  // ── Task Tools ───────────────────────────────────────────────────────

  private registerTaskTools(taskRepository: TaskRepository, taskExecutionService: TaskExecutionService): void {
    this.register('list_tasks', async () => {
      const tasks = await taskRepository.findAll();
      return tasks.map(mapTaskSummary);
    });

    this.register('get_task', async ({ id }: { id: string }) => {
      const task = await taskRepository.findById(id);
      if (!task) return { error: `Task ${id} não encontrada` };
      return {
        id: task.id,
        type: task.type,
        status: task.status,
        agencyId: task.agencyId ?? null,
        input: task.input ?? null,
        output: task.output ?? null,
        createdAt: task.createdAt,
        updatedAt: task.updatedAt,
      };
    });

    this.register('create_task', async ({ type, agencyId, commandId, input }: { type: string; agencyId?: string; commandId?: string; input?: string }) => {
      const task = await taskRepository.create({ type: type as any, agencyId, commandId, input });
      return { success: true, entity: 'task', action: 'created', id: task?.id, status: task?.status, navigateTo: { panel: 'TASKS_DASHBOARD' } };
    });

    this.register('execute_task', async ({ taskId }: { taskId: string }) => {
      const task = await taskRepository.findById(taskId);
      if (!task) return { error: `Task ${taskId} não encontrada` };
      if (task.status !== 'pending') return { error: `Task ${taskId} não está pendente (status: ${task.status})` };
      taskExecutionService.executeSafely(taskId);
      return { success: true, entity: 'task', action: 'executing', id: taskId, status: 'running' };
    });

    this.register('list_tasks_by_agency', async ({ agencyId }: { agencyId: string }) => {
      const tasks = await taskRepository.findByAgencyId(agencyId);
      return tasks.map(mapTaskSummary);
    });

    this.register('list_tasks_by_status', async ({ status }: { status: string }) => {
      const tasks = await taskRepository.findByStatus(status as any);
      return tasks.map(mapTaskSummary);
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
