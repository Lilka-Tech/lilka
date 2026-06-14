import { Injectable } from '@nestjs/common';
import { AgentRepository } from '@/server/lilka/agents/domain/repositories/agent.repository';
import type { SkillWithFiles } from '@/server/lilka/skills/domain/repositories/skill.repository';
import type { ToolCallPermissionEntity } from '@/server/lilka/tool-call-permissions/domain/entities/tool-call-permission.entity';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';
import type { UUID } from '@/server/shared/types/uuid';

export type ResolvedAgentCapabilities = {
  toolPermissions: ToolCallPermissionEntity[];
  skills: SkillWithFiles[];
};

@Injectable()
export class AgentCapabilityResolverService {
  constructor(private readonly agentRepository: AgentRepository) {}

  async resolve(agentId: UUID, _projectId?: UUID): Promise<ResolvedAgentCapabilities> {
    const agent = await this.agentRepository.findAgentById(agentId);
    const toolPermissions = agent.toolCallPermissions ?? [];

    const skills = toolPermissions.filter((p) => p.kind === ToolCallPermissionKind.SKILL && p.skill).map((p) => p.skill as SkillWithFiles);

    return { toolPermissions, skills };
  }
}
