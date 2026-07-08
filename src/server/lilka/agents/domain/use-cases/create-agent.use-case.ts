import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { DeepPartial } from 'typeorm';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import { AgentEntity } from '../entities/agent.entity';
import { AgentRepository } from '../repositories/agent.repository';
import { AcpToolPermissionFilterService } from '../services/acp-tool-permission-filter.service';

type AgentMutationData = DeepPartial<AgentEntity> & {
  modelId?: string | null;
};

@Injectable()
export class CreateAgentUseCase {
  constructor(
    @InjectPinoLogger(CreateAgentUseCase.name)
    private readonly logger: PinoLogger,
    private readonly agentRepository: AgentRepository,
    private readonly acpToolPermissionFilter: AcpToolPermissionFilterService,
  ) {}

  async execute(data: AgentMutationData): Promise<AgentEntity> {
    this.logger.info(`Creating agent with name ${data.name}`);

    const normalizedData = await this.normalizeAcpAgent(data);
    const { modelId, ...agentData } = normalizedData;
    const agent = await this.agentRepository.createAgent({
      ...agentData,
      ...(modelId ? { model: { id: modelId } } : {}),
    });

    this.logger.info(`Agent ${agent.id} created`);
    return agent;
  }

  private async normalizeAcpAgent(data: AgentMutationData): Promise<AgentMutationData> {
    const usesExternalAcp = data.type === AgentType.ACP || Boolean(data.acpCommand);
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
