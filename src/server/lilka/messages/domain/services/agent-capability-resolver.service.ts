import { Inject, Injectable } from '@nestjs/common';
import { assertAgentProjectScope } from '@/server/lilka/agents/domain/agent-project-scope';
import { AgentRepository } from '@/server/lilka/agents/domain/repositories/agent.repository';
import type { SkillWithFiles } from '@/server/lilka/skills/domain/repositories/skill.repository';
import { SkillValidatorService } from '@/server/lilka/skills/domain/services/skill-validator.service';
import type { ToolCallPermissionEntity } from '@/server/lilka/tool-call-permissions/domain/entities/tool-call-permission.entity';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';
import type { UUID } from '@/server/shared/types/uuid';

export type ResolvedAgentCapabilities = {
  toolPermissions: ToolCallPermissionEntity[];
  skills: SkillWithFiles[];
};

const GITHUB_PR_SIGNAL_PATTERNS = [/pull_request/i, /pull request/i, /create_pr/i, /github/i];

@Injectable()
export class AgentCapabilityResolverService {
  constructor(
    private readonly agentRepository: AgentRepository,
    @Inject(SkillValidatorService) private readonly skillValidator: Pick<SkillValidatorService, 'isInvalid'> = { isInvalid: () => false },
  ) {}

  async resolve(agentId: UUID, projectId?: UUID): Promise<ResolvedAgentCapabilities> {
    const agent = await this.agentRepository.findAgentById(agentId);
    if (projectId !== undefined) assertAgentProjectScope(agent, projectId);
    const toolPermissions = agent.toolCallPermissions ?? [];

    const effectiveProjectId = projectId ?? agent.scopeProjectId ?? undefined;
    const skills = toolPermissions
      .filter(
        (permission) =>
          permission.kind === ToolCallPermissionKind.SKILL &&
          permission.skill &&
          !this.skillValidator.isInvalid(permission.skill as SkillWithFiles) &&
          (!permission.skill.originProjectId || permission.skill.originProjectId === effectiveProjectId),
      )
      .map((permission) => permission.skill as SkillWithFiles);

    return { toolPermissions, skills };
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
