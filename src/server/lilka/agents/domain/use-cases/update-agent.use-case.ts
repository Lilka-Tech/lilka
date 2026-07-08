import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { DeepPartial } from 'typeorm';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import type { UUID } from '@/server/shared/types/uuid';
import { AgentEntity } from '../entities/agent.entity';
import { AgentRepository } from '../repositories/agent.repository';
import { AcpToolPermissionFilterService } from '../services/acp-tool-permission-filter.service';

type AgentMutationData = DeepPartial<AgentEntity> & {
  modelId?: string | null;
};

@Injectable()
export class UpdateAgentUseCase {
  constructor(
    @InjectPinoLogger(UpdateAgentUseCase.name)
    private readonly logger: PinoLogger,
    private readonly agentRepository: AgentRepository,
    private readonly acpToolPermissionFilter: AcpToolPermissionFilterService,
  ) {}

  async execute(id: UUID, data: AgentMutationData): Promise<AgentEntity> {
    this.logger.info(`Updating agent with id ${id}`);

    const currentAgent = await this.agentRepository.findAgentById(id);
    const normalizedData = await this.normalizeAcpAgent(currentAgent, data);
    const { modelId, ...agentData } = normalizedData;
    const agent = await this.agentRepository.updateAgent(id, {
      ...agentData,
      ...(modelId !== undefined ? { model: modelId ? { id: modelId } : null } : {}),
    });

    this.logger.info(`Agent with id ${id} updated`);
    return agent;
  }

  private async normalizeAcpAgent(currentAgent: AgentEntity, data: AgentMutationData): Promise<AgentMutationData> {
    const nextType = data.type ?? currentAgent.type;
    const nextAcpCommand = data.acpCommand !== undefined ? data.acpCommand : currentAgent.acpCommand;
    const usesExternalAcp = nextType === AgentType.ACP || Boolean(nextAcpCommand);
    if (!usesExternalAcp) return data;

    return {
      ...data,
      type: AgentType.ACP,
      model: null,
      modelId: null,
      fallbackModelIds: [],
      ...(data.toolCallPermissions !== undefined ? { toolCallPermissions: await this.acpToolPermissionFilter.filter(data.toolCallPermissions) } : {}),
    };
  }
}
