import { Injectable, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { GiveToolCallPermissionUseCase } from '@/server/lilka/agents/capabilities/application/use-cases/give-tool-call-permission.use-case';
import { ToolCallPermissionEntity } from '@/server/lilka/agents/capabilities/domain/entities/tool-call-permission.entity';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { QueryAgentsUseCase } from '@/server/lilka/agents/domain/use-cases/query-agents.use-case';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { LILKAGENT_NAME } from '@/server/shared/constants/lilkagent.constants';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';
import { isLilkaHeadless } from '@/server/shared/helpers/cli-runtime-flags.helper';
import type { UUID } from '@/server/shared/types/uuid';
import { ProjectPermissionsSeederRegistry } from '../../application/services/project-permissions-seeder-registry.service';
import { ToolRegistryContract } from '../../domain/contracts/tool-registry.contract';
import type { ToolEntity } from '../../domain/entities/tool.entity';
import { isToolPermissionSelectable } from '../../domain/services/capability-permission-policy.helpers';
import { HARNESS_CONTROL_TOOL_GROUP, SKILL_TOOL_GROUP, WORK_BROWSER_TOOL_GROUP, WORKSPACE_TOOL_GROUP } from '../../domain/types/tool.types';
import { QueryToolsUseCase } from '../../domain/use-cases/query-tools.use-case';
import { WEB_RESEARCH_AUTO_GRANT_TOOL_NAMES } from '../tools/system/general/web-research.constants';

const REMOTE_BRANCH_TOOL_GROUP = 'git_workspace';

const WORKSPACE_AND_EXECUTION_TOOL_NAMES = [
  'file_list',
  'file_read',
  'file_read_range',
  'file_find',
  'file_stat',
  'file_diff',
  'grep_search',
  'project_structure',
  'git_status',
  'git_diff',
  'file_write',
  'file_replace_text',
  'file_edit_range',
  'file_delete',
  'ast_edit',
  'run_shell',
] as const;

const META_HARNESS_LINE_AND_TASK_TOOL_NAMES = [
  'list_lines',
  'get_line',
  'create_line_workflow',
  'create_line',
  'update_line',
  'delete_line',
  'list_stations',
  'create_station',
  'create_parallel_station',
  'update_station',
  'delete_station',
  'set_station_sub_line',
  'create_task',
  'get_task',
  'list_tasks',
  'wait_for_task',
  'list_task_comments',
  'post_task_comments',
] as const;

const META_HARNESS_RESOURCE_TOOL_NAMES = [
  'list_agents',
  'get_agent',
  'create_agent',
  'update_agent',
  'delete_agent',
  'list_assignable_tools',
  'list_skills',
  'create_skill',
  'update_skill',
  'attach_skill_to_agent',
  'detach_skill_from_agent',
  'list_hook_packs',
  'create_hook_pack',
  'save_pack_hook',
  'toggle_pack_hook',
  'set_agent_hook_pack',
  'list_trigger_packs',
  'create_trigger_pack',
  'install_official_trigger_pack',
  'save_pack_trigger',
  'toggle_pack_trigger',
  'delete_trigger_pack',
  'list_eval_suites',
  'read_eval_suite',
  'save_eval_suite',
  'run_eval_suite',
  'list_eval_signals',
  'promote_trace_to_eval_case',
  'list_eval_proposals',
  'propose_eval',
  'list_mcps',
  'create_mcp',
  'connect_mcp',
] as const;

const SHARED_RUNTIME_TOOL_NAMES = [
  'list_models',
  'list_model_providers',
  'request_user_config',
  'request_secrets',
  'spawn_subagent_team',
  'memory_search',
  'memory_read',
  'memory_write',
  ...WEB_RESEARCH_AUTO_GRANT_TOOL_NAMES,
] as const;

const GLOBAL_ONLY_LILKAGENT_TOOL_NAMES = [
  'list_projects',
  'create_project',
  'update_project',
  'delete_project',
  'delegate_to_project',
  'get_setup_status',
  'get_user_settings',
  'update_user_settings',
  'list_acp_providers',
  'update_acp_provider',
] as const;

const PROJECT_LILKAGENT_ALLOWLIST = new Set<string>([
  ...WORKSPACE_AND_EXECUTION_TOOL_NAMES,
  ...META_HARNESS_LINE_AND_TASK_TOOL_NAMES,
  ...META_HARNESS_RESOURCE_TOOL_NAMES,
  ...SHARED_RUNTIME_TOOL_NAMES,
]);

const GLOBAL_LILKAGENT_ALLOWLIST = new Set<string>([...PROJECT_LILKAGENT_ALLOWLIST, ...GLOBAL_ONLY_LILKAGENT_TOOL_NAMES]);

/** Built-in system groups subject to curated allowlist convergence; custom user packs/tools are preserved. */
const MANAGED_SYSTEM_TOOL_GROUPS = new Set<string>([
  WORKSPACE_TOOL_GROUP,
  HARNESS_CONTROL_TOOL_GROUP,
  SKILL_TOOL_GROUP,
  WORK_BROWSER_TOOL_GROUP,
  REMOTE_BRANCH_TOOL_GROUP,
  'user_hooks',
  'filesystem',
  'git',
  'system',
  'shell',
  'code',
  'lsp',
  'debug',
  'ai',
  'decisions',
  'media-image',
  'media-audio',
  'media-video',
  'ambient-capture',
  'semantic',
  'video',
  'office',
  'subagent',
  'code_mode',
  'exploration',
  'agency-runtime',
]);

interface AgentToolPoolInputs {
  headless: boolean;
  remoteBranchProjectIds: Set<string>;
  selectableRegisteredNames: Set<string>;
  workBrowserToolNames: string[];
  remoteBranchToolNames: string[];
}

function buildAllowedToolNames(
  baseAllowlist: ReadonlySet<string>,
  extraGroupTools: readonly string[],
  selectableRegisteredNames: ReadonlySet<string>,
): Set<string> {
  const allowed = new Set<string>();
  for (const name of baseAllowlist) {
    if (selectableRegisteredNames.has(name) || WEB_RESEARCH_AUTO_GRANT_TOOL_NAMES.includes(name as (typeof WEB_RESEARCH_AUTO_GRANT_TOOL_NAMES)[number])) {
      allowed.add(name);
    }
  }
  for (const name of extraGroupTools) {
    if (selectableRegisteredNames.has(name)) {
      allowed.add(name);
    }
  }
  return allowed;
}

function buildProjectAgentToolPool(agent: AgentEntity, isRemoteProject: boolean, pools: AgentToolPoolInputs) {
  const extraTools = [...(pools.headless ? [] : pools.workBrowserToolNames), ...(isRemoteProject ? pools.remoteBranchToolNames : [])];
  const allowedNames = buildAllowedToolNames(PROJECT_LILKAGENT_ALLOWLIST, extraTools, pools.selectableRegisteredNames);
  return {
    agent,
    allowedNames,
    toolNames: [...allowedNames],
  };
}

function buildGlobalAgentToolPool(agent: AgentEntity, pools: AgentToolPoolInputs) {
  const extraTools = pools.headless ? [] : pools.workBrowserToolNames;
  const allowedNames = buildAllowedToolNames(GLOBAL_LILKAGENT_ALLOWLIST, extraTools, pools.selectableRegisteredNames);
  return {
    agent,
    allowedNames,
    toolNames: [...allowedNames],
  };
}

function extractToolGroupSlug(entity: ToolEntity): string | undefined {
  return typeof entity.group === 'string' ? entity.group : entity.group?.slug;
}

function isManagedBuiltinTool(entity: ToolEntity): boolean {
  if (entity.kind === 'custom' || entity.projectId) return false;
  const slug = extractToolGroupSlug(entity);
  if (!slug) return true;
  return MANAGED_SYSTEM_TOOL_GROUPS.has(slug);
}

function collectDisallowedManagedToolIds(toolsByName: Map<string, ToolEntity>, allowedNames: ReadonlySet<string>): UUID[] {
  const ids = new Set<UUID>();
  for (const entity of toolsByName.values()) {
    if (!entity.id || allowedNames.has(entity.name)) continue;
    if (isManagedBuiltinTool(entity)) {
      ids.add(entity.id as UUID);
    }
  }
  return [...ids];
}

@Injectable()
export class WorkspaceToolsPermissionsSeed {
  constructor(
    private readonly queryAgentsUseCase: QueryAgentsUseCase,
    @InjectRepository(ToolCallPermissionEntity)
    private readonly toolCallPermissionRepo: Repository<ToolCallPermissionEntity>,
    private readonly giveToolCallPermissionUseCase: GiveToolCallPermissionUseCase,
    private readonly queryToolsUseCase: QueryToolsUseCase,
    private readonly toolRegistry: ToolRegistryContract,
    @Optional()
    @InjectRepository(ProjectEntity)
    private readonly projectRepo?: Repository<ProjectEntity>,
    @Optional()
    private readonly seederRegistry?: ProjectPermissionsSeederRegistry,
  ) {
    this.seederRegistry?.register({
      seedForProject: (projectId: string) => this.seedPermissionsForProject(projectId),
    });
  }

  async seedPermissionsForProject(projectId: string): Promise<void> {
    const agents = await this.queryAgentsUseCase.execute();
    const targetName = LILKAGENT_NAME.toLowerCase();
    const projectAgent = agents.find((agent) => agent.scopeProjectId === projectId && agent.name.toLowerCase() === targetName);
    if (!projectAgent) return;
    await this.seedPermissions(projectAgent.id);
  }

  async seedPermissions(targetAgentId?: string): Promise<void> {
    const agents = await this.queryAgentsUseCase.execute();
    const defaultAgents = this.selectTargetDefaultAgents(agents, targetAgentId);
    if (defaultAgents.length === 0) return;

    const headless = isLilkaHeadless();
    const remoteBranchProjectIds = await this.loadRemoteBranchOnlyProjectIds(defaultAgents);
    const registeredTools = this.toolRegistry.values();
    const selectableRegisteredNames = new Set(registeredTools.filter((tool) => isToolPermissionSelectable(true, tool)).map((tool) => tool.name));
    const workBrowserToolNames = registeredTools.filter((tool) => tool.group === WORK_BROWSER_TOOL_GROUP).map((tool) => tool.name);
    const remoteBranchToolNames = registeredTools.filter((tool) => tool.group === REMOTE_BRANCH_TOOL_GROUP).map((tool) => tool.name);

    const agentPools = defaultAgents.map((agent) =>
      this.buildAgentToolPool(agent, {
        headless,
        remoteBranchProjectIds,
        selectableRegisteredNames,
        workBrowserToolNames,
        remoteBranchToolNames,
      }),
    );

    const neededNames = [...new Set([...agentPools.flatMap((entry) => entry.toolNames), ...registeredTools.map((tool) => tool.name)])];
    const toolsByName = await this.loadToolsByName(neededNames);
    const existingByAgent = await this.loadExistingToolIdsByAgent(defaultAgents.map((agent) => agent.id));

    for (const { agent, toolNames, allowedNames } of agentPools) {
      const disallowedToolIds = collectDisallowedManagedToolIds(toolsByName, allowedNames);
      await this.revokeDisallowedTools(agent.id, disallowedToolIds, existingByAgent);
      await this.grantMissingToolsForAgent(agent.id, toolNames, toolsByName, existingByAgent);
    }
  }

  private buildAgentToolPool(agent: AgentEntity, pools: AgentToolPoolInputs) {
    if (!agent.scopeProjectId) {
      return buildGlobalAgentToolPool(agent, pools);
    }
    const isRemoteProject = pools.remoteBranchProjectIds.has(agent.scopeProjectId);
    return buildProjectAgentToolPool(agent, isRemoteProject, pools);
  }

  private selectTargetDefaultAgents(agents: AgentEntity[], targetAgentId?: string): AgentEntity[] {
    const targetName = LILKAGENT_NAME.toLowerCase();
    return agents.filter((agent) => agent.name.toLowerCase() === targetName && (!targetAgentId || agent.id === targetAgentId));
  }

  private async loadRemoteBranchOnlyProjectIds(agents: AgentEntity[]): Promise<Set<string>> {
    const projectIds = [...new Set(agents.map((agent) => agent.scopeProjectId).filter((id): id is UUID => Boolean(id)))];
    if (projectIds.length === 0 || !this.projectRepo || typeof this.projectRepo.find !== 'function') return new Set();
    const projects = await this.projectRepo.find({ where: { id: In(projectIds) } }).catch(() => []);
    return new Set(projects.filter((project) => !project.localFolderPath?.trim() && (project.gitOrigins?.length ?? 0) > 0).map((project) => project.id));
  }

  private async revokeDisallowedTools(agentId: UUID, disallowedToolIds: UUID[], existingByAgent: Map<UUID, Set<UUID>> | null): Promise<void> {
    if (disallowedToolIds.length === 0 || typeof this.toolCallPermissionRepo.delete !== 'function') return;
    let toRevoke: UUID[];
    if (existingByAgent) {
      const existing = existingByAgent.get(agentId);
      toRevoke = existing ? disallowedToolIds.filter((id) => existing.has(id)) : [];
    } else {
      toRevoke = [];
      for (const id of disallowedToolIds) {
        if (await this.hasExistingPermission(agentId, id, null)) toRevoke.push(id);
      }
    }
    if (toRevoke.length === 0) return;
    await this.toolCallPermissionRepo.delete({
      agentId,
      kind: ToolCallPermissionKind.TOOL,
      toolId: In(toRevoke),
    });
    const existing = existingByAgent?.get(agentId);
    for (const id of toRevoke) existing?.delete(id);
  }

  private async loadToolsByName(neededNames: string[]): Promise<Map<string, ToolEntity>> {
    const byName = new Map<string, ToolEntity>();
    const allTools = await this.queryToolsUseCase.execute({});
    for (const tool of allTools) {
      if (!byName.has(tool.name)) byName.set(tool.name, tool);
    }
    if (byName.size > 0 || neededNames.length === 0) return byName;

    // Fallback for lightweight unit-test mocks that only handle `{ name }` queries.
    for (const name of neededNames) {
      const matched = await this.queryToolsUseCase.execute({ name });
      if (matched[0] && !byName.has(name)) byName.set(name, matched[0]);
    }
    return byName;
  }

  private async loadExistingToolIdsByAgent(agentIds: UUID[]): Promise<Map<UUID, Set<UUID>> | null> {
    if (typeof this.toolCallPermissionRepo.find !== 'function') return null;
    const rows = await this.toolCallPermissionRepo.find({
      where: {
        agentId: In(agentIds),
        kind: ToolCallPermissionKind.TOOL,
      },
    });
    const byAgent = new Map<UUID, Set<UUID>>();
    for (const row of rows) {
      if (!row.toolId) continue;
      const set = byAgent.get(row.agentId) ?? new Set<UUID>();
      set.add(row.toolId);
      byAgent.set(row.agentId, set);
    }
    return byAgent;
  }

  private async hasExistingPermission(agentId: UUID, toolId: UUID, existingByAgent: Map<UUID, Set<UUID>> | null): Promise<boolean> {
    if (existingByAgent) {
      return existingByAgent.get(agentId)?.has(toolId) ?? false;
    }
    const existing = await this.toolCallPermissionRepo.findOne({
      where: { agentId, kind: ToolCallPermissionKind.TOOL, toolId },
    });
    return Boolean(existing);
  }

  private async grantMissingToolsForAgent(
    agentId: UUID,
    toolNames: string[],
    toolsByName: Map<string, ToolEntity>,
    existingByAgent: Map<UUID, Set<UUID>> | null,
  ): Promise<void> {
    const knownSet = existingByAgent?.get(agentId) ?? (existingByAgent ? new Set<UUID>() : null);
    if (existingByAgent && knownSet && !existingByAgent.has(agentId)) {
      existingByAgent.set(agentId, knownSet);
    }

    for (const toolName of toolNames) {
      const toolEntity = toolsByName.get(toolName);
      if (!toolEntity) continue;
      const toolId = toolEntity.id as UUID;
      if (await this.hasExistingPermission(agentId, toolId, existingByAgent)) continue;

      await this.giveToolCallPermissionUseCase.execute({
        agentId,
        kind: ToolCallPermissionKind.TOOL,
        toolId,
      } as ToolCallPermissionEntity);
      knownSet?.add(toolId);
    }
  }
}
