import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Injectable, Optional } from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { DataSource, type Repository } from 'typeorm';
import { GiveToolCallPermissionUseCase } from '@/server/lilka/agents/capabilities/application/use-cases/give-tool-call-permission.use-case';
import { ToolCallPermissionEntity } from '@/server/lilka/agents/capabilities/domain/entities/tool-call-permission.entity';
import { DotAgentsHookLoaderService } from '@/server/lilka/hooks/application/services/dotagents-hook-loader.service';
import { ProjectHookDefaultsService } from '@/server/lilka/hooks/domain/services/project-hook-defaults.service';
import { LILKA_HOOKS_PACK_SLUG } from '@/server/lilka/hooks/outbound/packs/lilka-hooks';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { QuerySkillByNameUseCase } from '@/server/lilka/skills/domain/use-cases/query-skill-by-name.use-case';
import { LILKAGENT_CORE_SKILL_DEFINITIONS } from '@/server/lilka/skills/outbound/seed/core-skills.seed';
import { WorkBrowserPort } from '@/server/lilka/tools/domain/contracts/work-browser.port';
import { QueryToolsUseCase } from '@/server/lilka/tools/domain/use-cases/query-tools.use-case';
import { WEB_RESEARCH_AUTO_GRANT_TOOL_NAMES } from '@/server/lilka/tools/outbound/tools/system/general/web-research.constants';
import { WORK_BROWSER_ALL_TOOLS } from '@/server/lilka/tools/outbound/tools/system/work-browser/work-browser.constants';
import { LILKAGENT_DESCRIPTION, LILKAGENT_NAME } from '@/server/shared/constants/lilkagent.constants';
import { DOTAGENTS_LAYOUT, serializeAgentMarkdown } from '@/server/shared/dotagents';
import { AgentCapabilityMode } from '@/server/shared/enums/agents/agent-capability-mode.enum';
import { AgentScopeType } from '@/server/shared/enums/agents/agent-scope-type.enum';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import { ToolExecutionMode } from '@/server/shared/enums/agents/tool-execution-mode.enum';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';
import { isDefaultHooksDisabled, isLilkaHeadless } from '@/server/shared/helpers/cli-runtime-flags.helper';
import { serializeDataSourceWrite } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import type { UUID } from '@/server/shared/types/uuid';
import { CreateAgentUseCase } from '../../domain/use-cases/create-agent.use-case';
import { QueryAgentsUseCase } from '../../domain/use-cases/query-agents.use-case';
import { UpdateAgentUseCase } from '../../domain/use-cases/update-agent.use-case';
import { DEFAULT_SYSTEM_PROMPT, DEFAULT_SYSTEM_PROMPT_VERSION } from '../../outbound/seed/agent-system.prompts';
import { isPreviousManagedPrompt } from '../lilkagent-skill-discovery';

const MANAGED_PROJECT_PROMPT_VERSION_RE = /(?:^|\n)(2026-\d{2}-\d{2}\.project-assistant\.v\d+)$/;

function readCurrentHookPack(hookPack?: string | null): string {
  return hookPack ? hookPack.trim() : '';
}

function hasCustomPerEventHooks(hooks?: Record<string, unknown> | null): boolean {
  return hooks ? Object.values(hooks).some(Boolean) : false;
}

function shouldBindOfficialHookPack(bindings: { hookPack?: string | null; hooks?: Record<string, unknown> | null }): boolean {
  const currentPack = readCurrentHookPack(bindings.hookPack);
  if (currentPack === 'default-safety') return true;
  return !currentPack && !hasCustomPerEventHooks(bindings.hooks);
}

function formatErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function legacyDefaults(agent: { description?: string | null; temperature?: number | null }) {
  return {
    ...(!agent.description?.trim() ? { description: LILKAGENT_DESCRIPTION } : {}),
    toolUseMode: AgentCapabilityMode.TOOL_NAMES,
    injectSkillMarkdown: true,
    ...(agent.temperature === 0.7 ? { temperature: null } : {}),
  };
}

@Injectable()
export class ProjectLilkagentSeedService {
  constructor(
    @InjectPinoLogger(ProjectLilkagentSeedService.name)
    private readonly logger: PinoLogger,
    private readonly queryAgentsUseCase: QueryAgentsUseCase,
    private readonly createAgentUseCase: CreateAgentUseCase,
    private readonly updateAgentUseCase: UpdateAgentUseCase,
    private readonly querySkillByName: QuerySkillByNameUseCase,
    private readonly giveToolCallPermission: GiveToolCallPermissionUseCase,
    @InjectDataSource() private readonly database: DataSource,
    @Optional() private readonly queryToolsUseCase?: QueryToolsUseCase,
    @Optional()
    @InjectRepository(ToolCallPermissionEntity)
    private readonly toolCallPermissionRepo?: Repository<ToolCallPermissionEntity>,
    @Optional() private readonly hookDefaults?: ProjectHookDefaultsService,
    @Optional() private readonly workBrowser?: WorkBrowserPort,
    @Optional() private readonly dotAgentsHooks?: DotAgentsHookLoaderService,
  ) {}

  async ensureForProject(projectId: UUID | string): Promise<void> {
    return serializeDataSourceWrite(this.database, () => this.ensureCoordinated(projectId));
  }

  private async ensureCoordinated(projectId: UUID | string): Promise<void> {
    const agents = await this.queryAgentsUseCase.execute(projectId as UUID);
    const existing = agents.find((agent) => agent.name.toLowerCase() === LILKAGENT_NAME.toLowerCase());
    if (existing) {
      const prompt = existing.systemPrompt?.trim().replaceAll('\r\n', '\n') ?? '';
      const migration = this.promptMigration(prompt);
      const managed = prompt === DEFAULT_SYSTEM_PROMPT || migration !== null;
      await this.ensureCoreSkillsProvisioned(existing.id as UUID, String(projectId), managed);
      if (migration) {
        const patch = { systemPrompt: DEFAULT_SYSTEM_PROMPT, ...(migration === 'legacy' ? legacyDefaults(existing) : {}) };
        await this.updateAgentUseCase.execute(existing.id, patch, { nativeIdentityMigration: true });
      }
      await this.hookDefaults?.ensureForLilkagent(existing.id, String(projectId));
      await this.ensureProjectHookPackBinding(String(projectId));
      await this.attachWorkBrowserReadPermissions(existing.id as UUID);
      await this.attachAutoGrantedSystemReadTools(existing.id as UUID);
      return;
    }

    this.logger.info(`Creating ${LILKAGENT_NAME} for project ${projectId}`);
    const agent = await this.createAgentUseCase.execute(
      {
        name: LILKAGENT_NAME,
        description: LILKAGENT_DESCRIPTION,
        systemPrompt: DEFAULT_SYSTEM_PROMPT,
        scopeType: AgentScopeType.PROJECT,
        scopeProjectId: projectId as UUID,
        toolUseMode: AgentCapabilityMode.TOOL_NAMES,
        skillUseMode: AgentCapabilityMode.DISCOVERY,
        mcpUseMode: AgentCapabilityMode.DISCOVERY,
        toolExecutionMode: ToolExecutionMode.SYNC,
        injectProjectMemory: true,
        injectUserMemory: true,
        injectKnowledgeContext: true,
        injectSkillMarkdown: true,
      },
      { nativeIdentityMigration: true },
    );
    await this.ensureCoreSkillsProvisioned(agent.id as UUID, String(projectId));
    await this.attachWorkBrowserReadPermissions(agent.id as UUID);
    await this.attachAutoGrantedSystemReadTools(agent.id as UUID);
    await this.hookDefaults?.ensureForLilkagent(agent.id, String(projectId));
    await this.ensureProjectHookPackBinding(String(projectId));
  }

  private async ensureProjectLilkagentFileExists(projectId: string): Promise<void> {
    if (!this.database?.isInitialized) return;
    const project = await this.database
      .getRepository(ProjectEntity)
      .findOneBy({ id: projectId as UUID })
      .catch(() => null);
    const root = project?.localFolderPath?.trim();
    if (!root) return;
    const agentDir = join(root, '.agents', DOTAGENTS_LAYOUT.agentsDir, LILKAGENT_NAME);
    const agentPath = join(agentDir, DOTAGENTS_LAYOUT.agentFile);
    const legacyPath = join(agentDir, 'agent.md');
    const existing = (await readFile(agentPath, 'utf8').catch(() => null)) ?? (await readFile(legacyPath, 'utf8').catch(() => null));
    if (existing !== null) return;
    await mkdir(agentDir, { recursive: true });
    const serialized = serializeAgentMarkdown({
      frontmatter: {
        schema: 1,
        name: LILKAGENT_NAME,
        description: LILKAGENT_DESCRIPTION,
        type: AgentType.INTERNAL,
        hook_pack: LILKA_HOOKS_PACK_SLUG,
        capabilities: {
          tools: {
            mode: AgentCapabilityMode.TOOL_NAMES,
            execution: ToolExecutionMode.SYNC,
            allow: [],
            deny: [],
          },
          advisors: [],
          knowledge: [],
        },
        default_responses: [],
      },
      systemPrompt: DEFAULT_SYSTEM_PROMPT,
    });
    await writeFile(agentPath, serialized, 'utf8');
  }

  private async ensureProjectHookPackBinding(projectId: string): Promise<void> {
    if (!this.dotAgentsHooks || isDefaultHooksDisabled()) return;
    try {
      await this.bindOfficialHookPackIfNeeded(projectId, this.dotAgentsHooks);
    } catch (error) {
      this.logger.warn({ projectId, error: formatErrorMessage(error) }, 'Failed to bind lilka-hooks pack to project lilkagent');
    }
  }

  private async bindOfficialHookPackIfNeeded(projectId: string, hooks: DotAgentsHookLoaderService): Promise<void> {
    await this.ensureProjectLilkagentFileExists(projectId);
    const bindings = await hooks.readAgentBindings({ projectId, agentName: LILKAGENT_NAME });
    if (!bindings || !shouldBindOfficialHookPack(bindings)) return;
    await hooks.syncOfficialHookPack({
      packSlug: LILKA_HOOKS_PACK_SLUG,
      scope: 'user',
      projectId: null,
    });
    if (readCurrentHookPack(bindings.hookPack) === LILKA_HOOKS_PACK_SLUG) return;
    await hooks.writeAgentBindings({
      projectId,
      agentName: LILKAGENT_NAME,
      hookPack: LILKA_HOOKS_PACK_SLUG,
    });
  }

  private promptMigration(prompt: string): 'legacy' | 'prompt-only' | null {
    if (!prompt) return 'legacy';
    if (prompt === DEFAULT_SYSTEM_PROMPT) return null;
    if (prompt.startsWith('<!-- lilkagent-project-prompt:')) {
      return isPreviousManagedPrompt(prompt, 'project') ? 'prompt-only' : null;
    }
    const match = MANAGED_PROJECT_PROMPT_VERSION_RE.exec(prompt);
    return match && match[1] !== DEFAULT_SYSTEM_PROMPT_VERSION ? 'legacy' : null;
  }

  private async ensureCoreSkillsProvisioned(agentId: UUID, projectId: string, provision = true): Promise<void> {
    for (const definition of LILKAGENT_CORE_SKILL_DEFINITIONS) {
      const owned = await this.querySkillByName.execute(definition.name, projectId);
      if (owned?.originProjectId === projectId && !owned.originCapabilityId) {
        const bound = await this.toolCallPermissionRepo?.findOne({
          where: { agentId, kind: ToolCallPermissionKind.SKILL, skillId: owned.id as UUID },
        });
        // Existing project-owned packages respect the user's current bindings,
        // including an explicit revocation.
        if (bound) {
          const source = await this.querySkillByName.execute(definition.name, null, true);
          if (source?.installationOrigin === 'system' && source.id !== owned.id && !source.originCapabilityId) {
            await this.toolCallPermissionRepo?.delete({ agentId, kind: ToolCallPermissionKind.SKILL, skillId: source.id as UUID });
          }
        }
        continue;
      }
      if (!provision) continue;
      // Attach the single global system skill directly instead of cloning duplicate copies into every project.
      const skill = await this.querySkillByName.execute(definition.name, null, true);
      if (!skill || skill.originProjectId || skill.installationOrigin !== 'system' || skill.originCapabilityId) {
        throw new Error(`NATIVE_CORE_SKILL_UNAVAILABLE: ${definition.name}`);
      }
      const existing = await this.toolCallPermissionRepo?.findOne({
        where: { agentId, kind: ToolCallPermissionKind.SKILL, skillId: skill.id as UUID },
      });
      if (!existing) {
        await this.giveToolCallPermission.execute({ agentId, kind: ToolCallPermissionKind.SKILL, skillId: skill.id } as ToolCallPermissionEntity);
      }
    }
  }

  /** Read-only Work Browser tools are granted by default; actuation tools stay opt-in. */
  private async attachAutoGrantedSystemReadTools(agentId: UUID): Promise<void> {
    await this.attachToolPermissionsByName(agentId, WEB_RESEARCH_AUTO_GRANT_TOOL_NAMES);
  }

  /** Project default Lilkagent receives the full project-scoped Work Browser tool pack. */
  private async attachWorkBrowserReadPermissions(agentId: UUID): Promise<void> {
    if (!this.canAttachWorkBrowserTools()) return;
    await this.attachToolPermissionsByName(agentId, WORK_BROWSER_ALL_TOOLS);
  }

  private canAttachWorkBrowserTools(): boolean {
    if (isLilkaHeadless()) return false;
    return !this.workBrowser || this.workBrowser.isAvailable();
  }

  private async attachToolPermissionsByName(agentId: UUID, toolNames: readonly string[]): Promise<void> {
    if (!this.queryToolsUseCase || !this.giveToolCallPermission || !this.toolCallPermissionRepo) return;
    for (const toolName of toolNames) {
      await this.grantToolPermissionIfMissing(agentId, toolName);
    }
  }

  private async grantToolPermissionIfMissing(agentId: UUID, toolName: string): Promise<void> {
    if (!this.queryToolsUseCase || !this.toolCallPermissionRepo) return;
    const tools = await this.queryToolsUseCase.execute({ name: toolName });
    const tool = tools[0];
    if (!tool) return;
    const existing = await this.toolCallPermissionRepo.findOne({
      where: { agentId, kind: ToolCallPermissionKind.TOOL, toolId: tool.id as UUID },
    });
    if (existing) return;
    await this.giveToolCallPermission.execute({
      agentId,
      kind: ToolCallPermissionKind.TOOL,
      toolId: tool.id as UUID,
    } as ToolCallPermissionEntity);
  }
}
