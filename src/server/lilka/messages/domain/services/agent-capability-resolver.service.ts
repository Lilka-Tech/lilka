import { Inject, Injectable, Optional } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, In, IsNull } from 'typeorm';
import { isSystemTemplate, lilkagentSpecialistNames } from '@/server/lilka/agents/application/lilkagent-skill-discovery';
import type { ToolCallPermissionEntity } from '@/server/lilka/agents/capabilities/domain/entities/tool-call-permission.entity';
import { assertAgentProjectScope } from '@/server/lilka/agents/domain/agent-project-scope';
import { AgentRepository } from '@/server/lilka/agents/domain/repositories/agent.repository';
import { SkillEntity } from '@/server/lilka/skills/domain/entities/skill.entity';
import type { SkillWithFiles } from '@/server/lilka/skills/domain/repositories/skill.repository';
import { assertSkillMemorySources, reviewSkillMaterializationSources } from '@/server/lilka/skills/domain/services/skill-memory-source-guard';
import { SkillValidatorService } from '@/server/lilka/skills/domain/services/skill-validator.service';
import { isResourceNameTaken } from '@/server/shared/domain/resource-name-uniqueness';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';
import type { UUID } from '@/server/shared/types/uuid';

export type ResolvedAgentCapabilities = {
  toolPermissions: ToolCallPermissionEntity[];
  skills: (SkillWithFiles & { discoveryOnly?: boolean })[];
};

const GITHUB_PR_SIGNAL_PATTERNS = [/pull_request/i, /pull request/i, /create_pr/i, /github/i];

@Injectable()
export class AgentCapabilityResolverService {
  constructor(
    private readonly agentRepository: AgentRepository,
    @Inject(SkillValidatorService) private readonly skillValidator: Pick<SkillValidatorService, 'isInvalid'> = { isInvalid: () => false },
    @Optional() @InjectDataSource() private readonly db?: DataSource,
  ) {}

  async resolve(agentId: UUID, projectId?: UUID): Promise<ResolvedAgentCapabilities> {
    const agent = await this.agentRepository.findAgentById(agentId);
    if (projectId !== undefined) assertAgentProjectScope(agent, projectId);
    const attachedPermissions = agent.toolCallPermissions ?? [];

    const effectiveProjectId = projectId ?? agent.scopeProjectId ?? undefined;
    const toolPermissions = attachedPermissions.filter(
      (permission) =>
        permission.kind !== ToolCallPermissionKind.SKILL ||
        (permission.skill && (!permission.skill.originProjectId || permission.skill.originProjectId === effectiveProjectId)),
    );
    const attachedSkills = toolPermissions
      .filter(
        (permission) =>
          permission.kind === ToolCallPermissionKind.SKILL &&
          permission.skill &&
          !this.skillValidator.isInvalid(permission.skill as SkillWithFiles) &&
          (!permission.skill.originProjectId || permission.skill.originProjectId === effectiveProjectId),
      )
      .map((permission) => permission.skill as SkillWithFiles);

    if (this.db) for (const skill of attachedSkills) await assertSkillMemorySources(this.db, skill.id);
    const skills = await this.withSpecialists(attachedSkills, lilkagentSpecialistNames(agent, attachedSkills));
    return { toolPermissions, skills };
  }

  private async withSpecialists(attached: SkillWithFiles[], names: readonly string[]): Promise<ResolvedAgentCapabilities['skills']> {
    if (!names.length) return attached;
    const skills: ResolvedAgentCapabilities['skills'] = attached.map((skill) =>
      names.includes(skill.name) && isSystemTemplate(skill) ? { ...skill, files: [], discoveryOnly: true } : skill,
    );
    if (!this.db) return skills;

    // Resolve installed IDs only. read_skill loads the body by ID even when a project has a namesake.
    const templates = await this.db.getRepository(SkillEntity).find({
      where: {
        name: In(names),
        installationOrigin: 'system',
        originProjectId: IsNull(),
        originCapabilityId: IsNull(),
        clonedFromSkillId: IsNull(),
        files: { path: 'SKILL.md' },
      },
      order: { name: 'ASC' },
    });
    const { blocked } = await reviewSkillMaterializationSources(
      this.db,
      templates.map((skill) => skill.id),
    );
    for (const skill of templates) {
      if (blocked.has(skill.id) || this.skillValidator.isInvalid(skill) || isResourceNameTaken(skill.name, skills)) continue;
      skills.push({ ...skill, files: [], discoveryOnly: true });
    }
    return skills;
  }

  /**
   * True when the agent has at least one MCP tool-call permission whose
   * declared tools (or, failing that, its name) look like they can open
   * GitHub pull requests. Used to gate pull-request tooling
   * action so we don't silently no-op when no such MCP is attached.
   */
  async hasGithubPrCapableMcp(agentId: UUID): Promise<boolean> {
    const { toolPermissions } = await this.resolve(agentId);
    const mcpPermissions = toolPermissions.filter((p) => p.kind === ToolCallPermissionKind.MCP && p.mcp);

    return mcpPermissions.some((permission) => {
      const mcp = permission.mcp;
      if (!mcp) return false;

      const tools = mcp.tools ?? [];
      if (tools.length > 0) {
        return tools.some((tool) => this.matchesGithubPrSignal(`${tool.name} ${tool.description}`));
      }

      return this.matchesGithubPrSignal(mcp.name);
    });
  }

  private matchesGithubPrSignal(value: string | undefined | null): boolean {
    if (!value) return false;
    return GITHUB_PR_SIGNAL_PATTERNS.some((pattern) => pattern.test(value));
  }
}
