import { Injectable, Optional } from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { DataSource, type Repository } from 'typeorm';
import { GiveToolCallPermissionUseCase } from '@/server/lilka/agents/capabilities/application/use-cases/give-tool-call-permission.use-case';
import { ToolCallPermissionEntity } from '@/server/lilka/agents/capabilities/domain/entities/tool-call-permission.entity';
import { ProjectHookDefaultsService } from '@/server/lilka/hooks/domain/services/project-hook-defaults.service';
import { CloneSkillToProjectUseCase } from '@/server/lilka/skills/domain/use-cases/clone-skill-to-project.use-case';
import { QuerySkillByNameUseCase } from '@/server/lilka/skills/domain/use-cases/query-skill-by-name.use-case';
import { CORE_SKILL_DEFINITIONS } from '@/server/lilka/skills/outbound/seed/core-skills.seed';
import { QueryToolsUseCase } from '@/server/lilka/tools/domain/use-cases/query-tools.use-case';
import { WEB_RESEARCH_AUTO_GRANT_TOOL_NAMES } from '@/server/lilka/tools/outbound/tools/system/general/web-research.constants';
import { WORK_BROWSER_READ_TOOLS } from '@/server/lilka/tools/outbound/tools/system/work-browser/work-browser.constants';
import { LILKAGENT_DESCRIPTION, LILKAGENT_NAME } from '@/server/shared/constants/lilkagent.constants';
import { AgentCapabilityMode } from '@/server/shared/enums/agents/agent-capability-mode.enum';
import { AgentScopeType } from '@/server/shared/enums/agents/agent-scope-type.enum';
import { ToolExecutionMode } from '@/server/shared/enums/agents/tool-execution-mode.enum';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';
import { serializeDataSourceWrite } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import type { UUID } from '@/server/shared/types/uuid';
import { CreateAgentUseCase } from '../../domain/use-cases/create-agent.use-case';
import { QueryAgentsUseCase } from '../../domain/use-cases/query-agents.use-case';
import { UpdateAgentUseCase } from '../../domain/use-cases/update-agent.use-case';
import { DEFAULT_SYSTEM_PROMPT, DEFAULT_SYSTEM_PROMPT_VERSION } from '../../outbound/seed/agent-system.prompts';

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
    private readonly cloneSkillToProject: CloneSkillToProjectUseCase,
    @Optional() private readonly queryToolsUseCase?: QueryToolsUseCase,
    @Optional()
    @InjectRepository(ToolCallPermissionEntity)
    private readonly toolCallPermissionRepo?: Repository<ToolCallPermissionEntity>,
    @Optional() private readonly hookDefaults?: ProjectHookDefaultsService,
  ) {}

  async ensureForProject(projectId: UUID | string): Promise<void> {
    return serializeDataSourceWrite(this.database, () => this.ensureCoordinated(projectId));
  }

  private async ensureCoordinated(projectId: UUID | string): Promise<void> {
    const agents = await this.queryAgentsUseCase.execute(projectId as UUID);
    const existing = agents.find((agent) => agent.name.toLowerCase() === LILKAGENT_NAME.toLowerCase());
    if (existing) {
      const managed = existing.systemPrompt?.trim() === DEFAULT_SYSTEM_PROMPT.trim() || this.shouldMigrateDefaultPrompt(existing.systemPrompt);
      await this.ensureCoreSkillsProvisioned(existing.id as UUID, String(projectId), managed);
      if (this.shouldMigrateDefaultPrompt(existing.systemPrompt)) {
        await this.updateAgentUseCase.execute(
          existing.id,
          {
            description: LILKAGENT_DESCRIPTION,
            systemPrompt: DEFAULT_SYSTEM_PROMPT,
            injectSkillMarkdown: false,
          },
          { nativeIdentityMigration: true },
        );
      }
      await this.hookDefaults?.ensureForLilkagent(existing.id, String(projectId));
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
        temperature: 0.7,
        scopeType: AgentScopeType.PROJECT,
        scopeProjectId: projectId as UUID,
        toolUseMode: AgentCapabilityMode.DISCOVERY,
        skillUseMode: AgentCapabilityMode.DISCOVERY,
        mcpUseMode: AgentCapabilityMode.DISCOVERY,
        toolExecutionMode: ToolExecutionMode.SYNC,
        injectProjectMemory: true,
        injectUserMemory: true,
        injectKnowledgeContext: true,
        injectSkillMarkdown: false,
      },
      { nativeIdentityMigration: true },
    );
    await this.ensureCoreSkillsProvisioned(agent.id as UUID, String(projectId));
    await this.attachWorkBrowserReadPermissions(agent.id as UUID);
    await this.attachAutoGrantedSystemReadTools(agent.id as UUID);
    await this.hookDefaults?.ensureForLilkagent(agent.id, String(projectId));
  }

  private shouldMigrateDefaultPrompt(systemPrompt?: string | null): boolean {
    return !(systemPrompt?.trim() ?? '');
  }

  private async ensureCoreSkillsProvisioned(agentId: UUID, projectId: string, provision = true): Promise<void> {
    for (const definition of CORE_SKILL_DEFINITIONS) {
      const owned = await this.querySkillByName.execute(definition.name, projectId);
      if (owned?.originProjectId === projectId && !owned.originCapabilityId) {
        const bound = await this.toolCallPermissionRepo?.findOne({
          where: { agentId, kind: ToolCallPermissionKind.SKILL, skillId: owned.id as UUID },
        });
        // Existing project-owned packages respect the user's current bindings,
        // including an explicit revocation.
        if (bound) {
          const source = await this.querySkillByName.execute(definition.name, undefined, true);
          if (source?.installationOrigin === 'system' && source.id !== owned.id && !source.originCapabilityId) {
            await this.toolCallPermissionRepo?.delete({ agentId, kind: ToolCallPermissionKind.SKILL, skillId: source.id as UUID });
          }
        }
        continue;
      }
      if (!provision) continue;
      const skill = await this.querySkillByName.execute(definition.name, undefined, true);
      if (!skill || skill.installationOrigin !== 'system' || skill.originCapabilityId) throw new Error(`NATIVE_CORE_SKILL_UNAVAILABLE: ${definition.name}`);
      const projectSkill = await this.cloneSkillToProject.execute({ sourceSkillId: skill.id, targetProjectId: projectId });
      const existing = await this.toolCallPermissionRepo?.findOne({
        where: { agentId, kind: ToolCallPermissionKind.SKILL, skillId: projectSkill.id as UUID },
      });
      if (!existing) {
        await this.giveToolCallPermission.execute({ agentId, kind: ToolCallPermissionKind.SKILL, skillId: projectSkill.id } as ToolCallPermissionEntity);
      }
    }
  }

  /** Read-only Work Browser tools are granted by default; actuation tools stay opt-in (like computer_use). */
  private async attachAutoGrantedSystemReadTools(agentId: UUID): Promise<void> {
    if (!this.queryToolsUseCase || !this.giveToolCallPermission || !this.toolCallPermissionRepo) return;
    for (const toolName of WEB_RESEARCH_AUTO_GRANT_TOOL_NAMES) {
      const tools = await this.queryToolsUseCase.execute({ name: toolName });
      const tool = tools[0];
      if (!tool) continue;
      const existing = await this.toolCallPermissionRepo.findOne({
        where: { agentId, kind: ToolCallPermissionKind.TOOL, toolId: tool.id as UUID },
      });
      if (existing) continue;
      await this.giveToolCallPermission.execute({
        agentId,
        kind: ToolCallPermissionKind.TOOL,
        toolId: tool.id as UUID,
      } as ToolCallPermissionEntity);
    }
  }

  private async attachWorkBrowserReadPermissions(agentId: UUID): Promise<void> {
    if (!this.queryToolsUseCase || !this.giveToolCallPermission || !this.toolCallPermissionRepo) return;
    for (const toolName of WORK_BROWSER_READ_TOOLS) {
      const tools = await this.queryToolsUseCase.execute({ name: toolName });
      const tool = tools[0];
      if (!tool) continue;
      const existing = await this.toolCallPermissionRepo.findOne({
        where: { agentId, kind: ToolCallPermissionKind.TOOL, toolId: tool.id as UUID },
      });
      if (existing) continue;
      await this.giveToolCallPermission.execute({
        agentId,
        kind: ToolCallPermissionKind.TOOL,
        toolId: tool.id as UUID,
      } as ToolCallPermissionEntity);
    }
  }
}
