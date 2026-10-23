import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AcpProviderEntity } from '@/server/lilka/acps/domain/entities/acp-provider.entity';
import { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { ToolCallPermissionEntity } from '@/server/lilka/tool-call-permissions/domain/entities/tool-call-permission.entity';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';
import { evaluateSpecializedAgentPreflight, type SpecializedAgentPreflightResult } from '@/server/shared/specialized-agents/preflight';
import type { UUID } from '@/server/shared/types/uuid';
import { AgentEntity } from '../entities/agent.entity';

export type EvaluateSpecializedAgentPreflightInput = {
  agentId: UUID;
  engineSource: 'agent' | 'conversation';
  operationKind?: string;
  expectedContract?: { id: string; version: number };
};

@Injectable()
export class EvaluateSpecializedAgentPreflightUseCase {
  constructor(
    @InjectRepository(AgentEntity) private readonly agents: Repository<AgentEntity>,
    @InjectRepository(ModelEntity) private readonly models: Repository<ModelEntity>,
    @InjectRepository(AcpProviderEntity) private readonly acps: Repository<AcpProviderEntity>,
    @InjectRepository(ToolCallPermissionEntity) private readonly permissions: Repository<ToolCallPermissionEntity>,
  ) {}

  async execute(input: EvaluateSpecializedAgentPreflightInput): Promise<SpecializedAgentPreflightResult> {
    const agent = await this.agents.findOneBy({ id: input.agentId });
    if (!agent) throw new NotFoundException('Agent not found');
    const sequence = agent.executionSequence ?? [];
    let unavailableEngineCount = 0;
    if (input.engineSource === 'agent') {
      for (const engine of sequence) {
        const exists =
          engine.type === 'model'
            ? await this.models.exist({ where: { id: engine.id as UUID } })
            : await this.acps.exist({ where: { id: engine.id as UUID } });
        if (!exists) unavailableEngineCount += 1;
      }
    }
    const grantedToolRefs = await this.grantedToolRefs(agent.id);
    return evaluateSpecializedAgentPreflight({
      agent: {
        id: agent.id,
        ioProfile: agent.ioProfile,
        engineCount: sequence.length,
        unavailableEngineCount,
        grantedToolRefs,
      },
      consumer: {
        engineSource: input.engineSource,
        ...(input.operationKind ? { operationKind: input.operationKind } : {}),
        ...(input.expectedContract ? { expectedContract: input.expectedContract } : {}),
      },
    });
  }

  private async grantedToolRefs(agentId: UUID): Promise<string[]> {
    const permissions = await this.permissions.find({ where: { agentId, kind: ToolCallPermissionKind.TOOL }, relations: { tool: true } });
    return permissions.flatMap((permission) => [permission.tool?.ref, permission.tool?.runtimeName, permission.tool?.name]).filter((ref): ref is string => Boolean(ref));
  }
}
