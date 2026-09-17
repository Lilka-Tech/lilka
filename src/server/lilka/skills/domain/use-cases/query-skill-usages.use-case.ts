import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, In } from 'typeorm';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { StepEntity } from '@/server/lilka/steps/domain/entities/step.entity';
import { ToolCallPermissionEntity } from '@/server/lilka/tool-call-permissions/domain/entities/tool-call-permission.entity';
import type { UUID } from '@/server/shared/types/uuid';

export type SkillUsage =
  | { consumerType: 'agent'; consumerId: string; consumerName: string; projectId: string | null; agentId: string; agentName: string }
  | { consumerType: 'agency'; consumerId: string; consumerName: string; projectId: string | null; viaAgentIds: string[] };

@Injectable()
export class QuerySkillUsagesUseCase {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async execute(skillId: string): Promise<SkillUsage[]> {
    const permissions = await this.dataSource.getRepository(ToolCallPermissionEntity).find({ where: { skillId: skillId as UUID }, relations: ['agent'] });
    const agents = this.dataSource.getRepository(AgentEntity);
    const direct = await Promise.all(
      permissions.map(async (permission) => {
        const agent = permission.agent ?? (await agents.findOneByOrFail({ id: permission.agentId }));
        return {
          consumerType: 'agent' as const,
          consumerId: agent.id,
          consumerName: agent.name,
          projectId: agent.scopeProjectId ?? null,
          agentId: agent.id,
          agentName: agent.name,
        };
      }),
    );
    if (direct.length === 0) return [];
    const steps = await this.dataSource.getRepository(StepEntity).find({
      where: { agentId: In(direct.map((usage) => usage.agentId) as UUID[]) },
      relations: ['agency'],
    });
    const agencies = new Map<string, Extract<SkillUsage, { consumerType: 'agency' }>>();
    for (const step of steps) {
      if (!step.agency) continue;
      const existing = agencies.get(step.agency.id);
      const viaAgentIds = new Set(existing?.viaAgentIds ?? []);
      if (step.agentId) viaAgentIds.add(step.agentId);
      agencies.set(step.agency.id, {
        consumerType: 'agency',
        consumerId: step.agency.id,
        consumerName: step.agency.name,
        projectId: step.agency.projectId ?? step.agency.originProjectId ?? null,
        viaAgentIds: [...viaAgentIds],
      });
    }
    return [...direct, ...agencies.values()];
  }
}
