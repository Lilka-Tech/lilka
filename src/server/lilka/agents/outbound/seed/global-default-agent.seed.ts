import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { Injectable, Optional } from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, In, type Repository } from 'typeorm';
import { GiveToolCallPermissionUseCase } from '@/server/lilka/agents/capabilities/application/use-cases/give-tool-call-permission.use-case';
import { ToolCallPermissionEntity } from '@/server/lilka/agents/capabilities/domain/entities/tool-call-permission.entity';
import { DotAgentsHookLoaderService } from '@/server/lilka/hooks/application/services/dotagents-hook-loader.service';
import { ProjectHookDefaultsService } from '@/server/lilka/hooks/domain/services/project-hook-defaults.service';
import { LILKA_HOOKS_PACK_SLUG } from '@/server/lilka/hooks/outbound/packs/lilka-hooks';
import { QuerySkillByNameUseCase } from '@/server/lilka/skills/domain/use-cases/query-skill-by-name.use-case';
import { LILKAGENT_CORE_SKILL_DEFINITIONS } from '@/server/lilka/skills/outbound/seed/core-skills.seed';
import {
  GLOBAL_LILKAGENT_DESCRIPTION,
  GLOBAL_LILKAGENT_PROMPT,
  LEGACY_GLOBAL_LILKAGENT_PROMPT,
  LILKAGENT_DESCRIPTION,
  LILKAGENT_NAME,
} from '@/server/shared/constants/lilkagent.constants';
import { DOTAGENTS_LAYOUT, parseAgentMarkdown, serializeAgentMarkdown } from '@/server/shared/dotagents';
import { AgentCapabilityMode } from '@/server/shared/enums/agents/agent-capability-mode.enum';
import { AgentScopeType } from '@/server/shared/enums/agents/agent-scope-type.enum';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import { ToolExecutionMode } from '@/server/shared/enums/agents/tool-execution-mode.enum';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';
import { isDefaultHooksDisabled } from '@/server/shared/helpers/cli-runtime-flags.helper';
import { resolveDotAgentsUserRoot } from '@/server/shared/helpers/dotagents-home.helper';
import { serializeDataSourceWrite } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import type { UUID } from '@/server/shared/types/uuid';
import { isPreviousManagedPrompt } from '../../application/lilkagent-skill-discovery';
import { AgentEntity } from '../../domain/entities/agent.entity';
import { CreateAgentUseCase } from '../../domain/use-cases/create-agent.use-case';
import { QueryAgentsUseCase } from '../../domain/use-cases/query-agents.use-case';
import { UpdateAgentUseCase } from '../../domain/use-cases/update-agent.use-case';

export { GLOBAL_LILKAGENT_PROMPT };

const LEGACY_GLOBAL_PROMPT_VERSION_RE = /^<!--\s*lilkagent-global-prompt:2026-\d{2}-\d{2}\.global-companion\.v[1-9]\s*-->/;
const LEGACY_PROJECT_ASSISTANT_VERSION_RE = /(?:^|\n)2026-\d{2}-\d{2}\.project-assistant\.v\d+$/;
const RETIRED_LILKAGENT_SKILL_RE = /^lilka-(?:agent-agency-architect|workspace-manager)(?:-\d+)?$|^lilka-harness-engineer-\d+$/i;
const RETIRED_LILKAGENT_TOOL_SLUGS = new Set([
  'list_steps',
  'create_step',
  'create_parallel_step',
  'add_parallel_step',
  'set_step_sub_agency',
  'update_step',
  'delete_step',
  'list_agencies',
  'get_agency',
  'create_agency',
  'update_agency',
  'delete_agency',
  'link_agency_to_project',
  'unlink_agency_from_project',
  'list_tasks_by_agency',
  'execute',
  'list_tools',
]);

export const RETIRED_SEEDED_SYSTEM_AGENT_NAMES = [
  'Context Compressor',
  'Conversation Titler',
  'Chronicle Curator',
  'Operational Memory Curator',
  'Improvement Manager',
] as const;

export const RETIRED_GLOBAL_AGENT_DIR_SLUGS = [
  'orch',
  'improvement-manager',
  'operational-memory-curator',
  'context-compressor',
  'conversation-titler',
  'memory-manager',
  'chronicle-curator',
] as const;

/** Ensures the single global default agent (`lilkagent` / Lil K-agent) and removes retired default system seed agents. */
@Injectable()
export class GlobalDefaultAgentSeed {
  constructor(
    private readonly queryAgents: QueryAgentsUseCase,
    private readonly createAgent: CreateAgentUseCase,
    @Optional() @InjectDataSource() private readonly dataSource?: DataSource,
    @Optional() private readonly updateAgent?: UpdateAgentUseCase,
    @Optional() private readonly querySkillByName?: QuerySkillByNameUseCase,
    @Optional() private readonly giveToolCallPermission?: GiveToolCallPermissionUseCase,
    @Optional()
    @InjectRepository(ToolCallPermissionEntity)
    private readonly toolCallPermissionRepo?: Repository<ToolCallPermissionEntity>,
    @Optional() private readonly hookDefaults?: ProjectHookDefaultsService,
    @Optional() private readonly dotAgentsHooks?: DotAgentsHookLoaderService,
  ) {}

  async runBootstrap(): Promise<void> {
    await this.cleanupRetiredSeededAgents();
    const agents = await this.queryAgents.execute();
    const existing = agents.find((agent) => agent.name.toLowerCase() === LILKAGENT_NAME.toLowerCase() && !agent.scopeProjectId);
    if (existing) {
      await this.upgradeExistingGlobalAgent(existing);
      return;
    }

    const created = await this.createAgent.execute(
      {
        name: LILKAGENT_NAME,
        description: GLOBAL_LILKAGENT_DESCRIPTION,
        systemPrompt: GLOBAL_LILKAGENT_PROMPT,
        scopeType: AgentScopeType.GLOBAL,
        scopeProjectId: null,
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
    if (created?.id) {
      await this.attachCoreSkillsIfEmpty(created.id as UUID);
      await this.hookDefaults?.ensureForGlobalLilkagent(created.id);
      await this.ensureDefaultHookPackBinding();
    }
  }

  private async upgradeExistingGlobalAgent(existing: AgentEntity): Promise<void> {
    const patch: Partial<AgentEntity> = {};
    const currentPrompt = existing.systemPrompt?.trim() ?? '';
    const migration = this.promptMigration(currentPrompt);
    if (migration) patch.systemPrompt = GLOBAL_LILKAGENT_PROMPT;
    if (migration === 'legacy') {
      patch.toolUseMode = AgentCapabilityMode.TOOL_NAMES;
      patch.injectSkillMarkdown = true;
      if (existing.temperature === 0.7) {
        patch.temperature = null;
      }
    }
    const currentDescription = existing.description?.trim() ?? '';
    if (!currentDescription || currentDescription === LILKAGENT_DESCRIPTION.trim()) {
      patch.description = GLOBAL_LILKAGENT_DESCRIPTION;
    }
    if (Object.keys(patch).length > 0 && this.updateAgent && existing.id) {
      await this.updateAgent.execute(existing.id, patch, { nativeIdentityMigration: true });
    }
    if (existing.id) {
      // An empty selection on an already provisioned companion can be an explicit revocation.
      if (migration === 'legacy') await this.attachCoreSkillsIfEmpty(existing.id as UUID);
      await this.hookDefaults?.ensureForGlobalLilkagent(existing.id);
      await this.ensureDefaultHookPackBinding();
    }
    await this.reprojectGlobalLilkagentFile();
  }

  private promptMigration(prompt: string): 'legacy' | 'prompt-only' | null {
    if (prompt === GLOBAL_LILKAGENT_PROMPT) return null;
    if (!prompt || prompt === LEGACY_GLOBAL_LILKAGENT_PROMPT.trim() || LEGACY_GLOBAL_PROMPT_VERSION_RE.test(prompt)) return 'legacy';
    if (prompt.startsWith('<!-- lilkagent-global-prompt:')) {
      return isPreviousManagedPrompt(prompt, 'global') ? 'prompt-only' : null;
    }
    return LEGACY_PROJECT_ASSISTANT_VERSION_RE.test(prompt) ? 'legacy' : null;
  }

  private async reprojectGlobalLilkagentFile(): Promise<void> {
    const agentDir = join(resolveDotAgentsUserRoot(), DOTAGENTS_LAYOUT.agentsDir, LILKAGENT_NAME);
    let agentPath: string | null = null;
    let existingSource: string | null = null;
    for (const filename of [DOTAGENTS_LAYOUT.agentFile, 'agent.md']) {
      const candidate = join(agentDir, filename);
      const raw = await readFile(candidate, 'utf8').catch(() => null);
      if (raw !== null) {
        agentPath = candidate;
        existingSource = raw;
        break;
      }
    }
    if (!agentPath || existingSource === null) return;

    let doc: ReturnType<typeof parseAgentMarkdown>;
    try {
      doc = parseAgentMarkdown(existingSource);
    } catch {
      return;
    }

    const migration = this.promptMigration(doc.systemPrompt.trim());
    const needsPromptUpgrade = migration !== null;
    const currentDescription = doc.frontmatter.description?.trim() ?? '';
    const needsDescriptionUpgrade = !currentDescription || currentDescription === LILKAGENT_DESCRIPTION.trim();

    const currentSkills = doc.frontmatter.capabilities?.skills?.allow ?? [];
    const cleanedSkills = currentSkills.filter((slug) => !RETIRED_LILKAGENT_SKILL_RE.test(slug));
    const skillsChanged = cleanedSkills.length !== currentSkills.length;
    if (skillsChanged && !cleanedSkills.some((slug) => slug.toLowerCase() === 'lilka-harness-engineer')) {
      cleanedSkills.push('lilka-harness-engineer');
    }

    const currentTools = doc.frontmatter.capabilities?.tools?.allow ?? [];
    const cleanedTools = currentTools.filter((slug) => !RETIRED_LILKAGENT_TOOL_SLUGS.has(slug));
    const toolsChanged = cleanedTools.length !== currentTools.length;
    const currentToolMode = doc.frontmatter.capabilities?.tools?.mode;
    const needsToolModeUpgrade = (migration === 'legacy' || toolsChanged) && (!currentToolMode || currentToolMode === AgentCapabilityMode.DISCOVERY);
    const currentHookPack = doc.frontmatter.hook_pack?.trim() ?? '';
    const hasCustomPerEventHooks = Object.values(doc.frontmatter.hooks ?? {}).some((value) => Boolean(value));
    const needsHookPackUpgrade = currentHookPack === 'default-safety' || (!currentHookPack && !hasCustomPerEventHooks);
    const shouldStripLegacyTemperature = migration === 'legacy' && doc.frontmatter.parameters?.temperature === 0.7;

    if (!needsPromptUpgrade && !needsDescriptionUpgrade && !skillsChanged && !toolsChanged && !needsToolModeUpgrade && !needsHookPackUpgrade) return;

    let nextParameters = doc.frontmatter.parameters;
    if (shouldStripLegacyTemperature && doc.frontmatter.parameters) {
      const { temperature: _legacyTemperature, ...remainingParameters } = doc.frontmatter.parameters;
      nextParameters = Object.keys(remainingParameters).length > 0 ? remainingParameters : undefined;
    }

    const { parameters: _existingParameters, ...baseFrontmatter } = doc.frontmatter;
    const nextFrontmatter = {
      ...baseFrontmatter,
      ...(nextParameters ? { parameters: nextParameters } : {}),
      ...(needsDescriptionUpgrade ? { description: GLOBAL_LILKAGENT_DESCRIPTION } : {}),
      ...(needsHookPackUpgrade ? { hook_pack: LILKA_HOOKS_PACK_SLUG } : {}),
      ...(migration === 'legacy' && doc.frontmatter.context
        ? {
            context: {
              ...doc.frontmatter.context,
              inject_skill_markdown: true,
            },
          }
        : {}),
      ...(skillsChanged || toolsChanged || needsToolModeUpgrade
        ? {
            capabilities: {
              ...doc.frontmatter.capabilities,
              ...(skillsChanged
                ? {
                    skills: {
                      mode: doc.frontmatter.capabilities?.skills?.mode ?? AgentCapabilityMode.DISCOVERY,
                      deny: doc.frontmatter.capabilities?.skills?.deny ?? [],
                      allow: cleanedSkills,
                    },
                  }
                : {}),
              ...(toolsChanged || needsToolModeUpgrade
                ? {
                    tools: {
                      mode: needsToolModeUpgrade
                        ? AgentCapabilityMode.TOOL_NAMES
                        : (doc.frontmatter.capabilities?.tools?.mode ?? AgentCapabilityMode.DISCOVERY),
                      execution: doc.frontmatter.capabilities?.tools?.execution ?? ToolExecutionMode.SYNC,
                      deny: doc.frontmatter.capabilities?.tools?.deny ?? [],
                      allow: cleanedTools,
                    },
                  }
                : {}),
            },
          }
        : {}),
    };

    const serialized = serializeAgentMarkdown(
      {
        frontmatter: nextFrontmatter as typeof doc.frontmatter,
        systemPrompt: needsPromptUpgrade ? GLOBAL_LILKAGENT_PROMPT : doc.systemPrompt,
      },
      existingSource,
    );
    const tempPath = join(dirname(agentPath), `.agent-${randomUUID()}.tmp`);
    try {
      await writeFile(tempPath, serialized, 'utf8');
      await rename(tempPath, agentPath);
    } catch {
      await rm(tempPath, { force: true }).catch(() => undefined);
    }
  }

  private async attachCoreSkillsIfEmpty(agentId: UUID): Promise<void> {
    if (!this.querySkillByName || !this.giveToolCallPermission || !this.toolCallPermissionRepo) return;
    const existingSkills = await this.toolCallPermissionRepo.find({
      where: { agentId, kind: ToolCallPermissionKind.SKILL },
    });
    // Only seed Core Skills when the global agent currently has no skill attachments,
    // so explicit user curation/revocation of individual skills is preserved.
    if (existingSkills.length > 0) return;

    for (const definition of LILKAGENT_CORE_SKILL_DEFINITIONS) {
      const skill = await this.querySkillByName.execute(definition.name, null, true);
      if (!skill || skill.originProjectId || skill.installationOrigin !== 'system' || skill.originCapabilityId) continue;
      const alreadyBound = await this.toolCallPermissionRepo.findOne({
        where: { agentId, kind: ToolCallPermissionKind.SKILL, skillId: skill.id as UUID },
      });
      if (alreadyBound) continue;
      try {
        await this.giveToolCallPermission.execute({
          agentId,
          kind: ToolCallPermissionKind.SKILL,
          skillId: skill.id as UUID,
        } as ToolCallPermissionEntity);
      } catch {
        // Non-fatal: never block startup if a legacy skill row cannot be attached.
      }
    }
  }

  private shouldAssignDefaultHookPack(bindings: { hookPack?: string | null; hooks?: Record<string, unknown> } | null | undefined): boolean {
    if (!bindings) return true;
    if (bindings.hookPack && bindings.hookPack !== 'default-safety') return false;
    return Boolean(bindings.hookPack) || !Object.values(bindings.hooks ?? {}).some(Boolean);
  }

  private async ensureGlobalLilkagentFileExists(): Promise<void> {
    const agentDir = join(resolveDotAgentsUserRoot(), DOTAGENTS_LAYOUT.agentsDir, LILKAGENT_NAME);
    const agentPath = join(agentDir, DOTAGENTS_LAYOUT.agentFile);
    const legacyPath = join(agentDir, 'agent.md');
    const existing = (await readFile(agentPath, 'utf8').catch(() => null)) ?? (await readFile(legacyPath, 'utf8').catch(() => null));
    if (existing !== null) return;
    await mkdir(agentDir, { recursive: true });
    const serialized = serializeAgentMarkdown({
      frontmatter: {
        schema: 1,
        name: LILKAGENT_NAME,
        description: GLOBAL_LILKAGENT_DESCRIPTION,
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
      systemPrompt: GLOBAL_LILKAGENT_PROMPT,
    });
    await writeFile(agentPath, serialized, 'utf8');
  }

  private async ensureDefaultHookPackBinding(): Promise<void> {
    if (!this.dotAgentsHooks || isDefaultHooksDisabled()) return;
    try {
      await this.ensureGlobalLilkagentFileExists();
      const bindings = await this.dotAgentsHooks.readAgentBindings({ projectId: null, agentName: LILKAGENT_NAME });
      if (!this.shouldAssignDefaultHookPack(bindings)) return;
      await this.dotAgentsHooks.syncOfficialHookPack({
        packSlug: LILKA_HOOKS_PACK_SLUG,
        scope: 'user',
        projectId: null,
      });
      if (bindings?.hookPack === LILKA_HOOKS_PACK_SLUG) return;
      await this.dotAgentsHooks.writeAgentBindings({
        projectId: null,
        agentName: LILKAGENT_NAME,
        hookPack: LILKA_HOOKS_PACK_SLUG,
      });
    } catch {
      return;
    }
  }

  private async cleanupRetiredSeededAgents(): Promise<void> {
    await this.cleanupRetiredGlobalAgentDirectories();
    const dataSource = this.dataSource;
    if (!dataSource?.isInitialized) return;
    const retired = await dataSource.getRepository(AgentEntity).find({
      where: {
        type: AgentType.SYSTEM,
        name: In([...RETIRED_SEEDED_SYSTEM_AGENT_NAMES]),
      },
      select: { id: true },
    });
    if (retired.length === 0) return;

    const ids = retired.map((agent) => agent.id);
    const placeholders = ids.map(() => '?').join(', ');
    await serializeDataSourceWrite(dataSource, () =>
      dataSource.transaction(async (manager) => {
        await manager.query(`UPDATE step_entity SET agentId = NULL WHERE agentId IN (${placeholders})`, ids);
        await manager.query(`DELETE FROM tool_call_permission WHERE agentId IN (${placeholders}) OR advisorAgentId IN (${placeholders})`, [...ids, ...ids]);
        await manager.query(`DELETE FROM agent_knowledge_lab_binding_entity WHERE agentId IN (${placeholders})`, ids);
        await manager.query(`DELETE FROM hook_definition_entity WHERE ownerType = 'agent' AND ownerId IN (${placeholders})`, ids);
        await manager.getRepository(AgentEntity).delete({ id: In(ids) });
      }),
    );
  }

  private async cleanupRetiredGlobalAgentDirectories(): Promise<void> {
    const agentsRoot = join(resolveDotAgentsUserRoot(), DOTAGENTS_LAYOUT.agentsDir);
    for (const slug of RETIRED_GLOBAL_AGENT_DIR_SLUGS) {
      await rm(join(agentsRoot, slug), { recursive: true, force: true }).catch(() => undefined);
    }
  }
}
