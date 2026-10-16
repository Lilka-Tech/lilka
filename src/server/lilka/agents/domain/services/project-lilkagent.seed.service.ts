import { Injectable, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { Repository } from 'typeorm';
import { GiveToolCallPermissionUseCase } from '@/server/lilka/tool-call-permissions/application/use-cases/give-tool-call-permission.use-case';
import { ToolCallPermissionEntity } from '@/server/lilka/tool-call-permissions/domain/entities/tool-call-permission.entity';
import { QuerySkillByNameUseCase } from '@/server/lilka/skills/domain/use-cases/query-skill-by-name.use-case';
import { AgentCapabilityMode } from '@/server/shared/enums/agents/agent-capability-mode.enum';
import { AgentScopeType } from '@/server/shared/enums/agents/agent-scope-type.enum';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';
import { ToolExecutionMode } from '@/server/shared/enums/agents/tool-execution-mode.enum';
import {
  LILKAGENT_DESCRIPTION,
  LILKAGENT_LEGACY_AGENT_NAMES,
  LILKAGENT_NAME,
} from '@/server/shared/constants/lilkagent.constants';
import type { UUID } from '@/server/shared/types/uuid';
import { CreateAgentUseCase } from '../use-cases/create-agent.use-case';
import { QueryAgentsUseCase } from '../use-cases/query-agents.use-case';
import { DEFAULT_SYSTEM_PROMPT, DEFAULT_SYSTEM_PROMPT_VERSION } from '../../outbound/seed/agent-system.prompts';
import { UpdateAgentUseCase } from '../use-cases/update-agent.use-case';
import { ProjectHookDefaultsService } from '@/server/lilka/hooks/domain/services/project-hook-defaults.service';
import { CORE_SKILL_DEFINITIONS } from '@/server/lilka/skills/outbound/seed/core-skills.seed';
import { QueryToolsUseCase } from '@/server/lilka/tools/domain/use-cases/query-tools.use-case';
import { WORK_BROWSER_READ_TOOLS } from '@/server/lilka/tools/outbound/tools/system/work-browser/work-browser.constants';

@Injectable()
export class ProjectLilkagentSeedService {
  constructor(
    @InjectPinoLogger(ProjectLilkagentSeedService.name)
    private readonly logger: PinoLogger,
    private readonly queryAgentsUseCase: QueryAgentsUseCase,
    private readonly createAgentUseCase: CreateAgentUseCase,
    private readonly updateAgentUseCase: UpdateAgentUseCase,
    @Optional() private readonly querySkillByName?: QuerySkillByNameUseCase,
    @Optional() private readonly giveToolCallPermission?: GiveToolCallPermissionUseCase,
    @Optional() private readonly queryToolsUseCase?: QueryToolsUseCase,
    @Optional()
    @InjectRepository(ToolCallPermissionEntity)
    private readonly toolCallPermissionRepo?: Repository<ToolCallPermissionEntity>,
    @Optional() private readonly hookDefaults?: ProjectHookDefaultsService,
  ) {}

  async ensureForProject(projectId: UUID | string): Promise<void> {
    const agents = await this.queryAgentsUseCase.execute(projectId as UUID);
    const existing =
      agents.find((agent) => agent.name.toLowerCase() === LILKAGENT_NAME.toLowerCase()) ??
      agents.find((agent) => LILKAGENT_LEGACY_AGENT_NAMES.some((legacy) => legacy.toLowerCase() === agent.name.toLowerCase()));
    if (existing) {
      if (this.shouldMigrateDefaultPrompt(existing.systemPrompt)) {
        await this.updateAgentUseCase.execute(
          existing.id,
          {
            description: LILKAGENT_DESCRIPTION,
            systemPrompt: DEFAULT_SYSTEM_PROMPT,
          },
          { nativeIdentityMigration: true },
        );
      }
      await this.hookDefaults?.ensureForLilkagent(existing.id, String(projectId));
      await this.attachWorkBrowserReadPermissions(existing.id as UUID);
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
        toolUseMode: AgentCapabilityMode.DIRECT,
        skillUseMode: AgentCapabilityMode.DIRECT,
        mcpUseMode: AgentCapabilityMode.DIRECT,
        toolExecutionMode: ToolExecutionMode.SYNC,
        injectProjectMemory: true,
        injectUserMemory: true,
        injectKnowledgeContext: true,
        injectSkillMarkdown: true,
      },
      { nativeIdentityMigration: true },
    );
    await this.attachCoreSkills(agent.id as UUID);
    await this.attachWorkBrowserReadPermissions(agent.id as UUID);
    await this.hookDefaults?.ensureForLilkagent(agent.id, String(projectId));
  }

  private shouldMigrateDefaultPrompt(systemPrompt?: string | null): boolean {
    const prompt = systemPrompt?.trim() ?? '';
    if (!prompt) return true;
    if (prompt.includes(DEFAULT_SYSTEM_PROMPT_VERSION)) return false;
    if (prompt.includes('2026-10-12.project-assistant.v3')) return true;
    return prompt.includes('2026-06-12.workspace-operator.v2') || prompt === 'You are the main assistant of Lilka.';
  }

  private async attachCoreSkills(agentId: UUID): Promise<void> {
    if (!this.querySkillByName || !this.giveToolCallPermission) return;
    for (const definition of CORE_SKILL_DEFINITIONS) {
      const skill = await this.querySkillByName.execute(definition.name);
      if (!skill) continue;
      await this.giveToolCallPermission.execute({
        agentId,
        kind: ToolCallPermissionKind.SKILL,
        skillId: skill.id,
      } as ToolCallPermissionEntity);
    }
  }

  /** Read-only Work Browser tools are granted by default; actuation tools stay opt-in (like computer_use). */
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
