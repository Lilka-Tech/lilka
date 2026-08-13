import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { AgentRepository } from '@/server/lilka/agents/domain/repositories/agent.repository';
import { UpdateAgentUseCase } from '@/server/lilka/agents/domain/use-cases/update-agent.use-case';
import type { UUID } from '@/server/shared/types/uuid';
import { StepRepository } from '../repositories/step.repository';

@Injectable()
export class ApplyModelConfigToAgencyAgentsUseCase {
  constructor(
    @InjectPinoLogger(ApplyModelConfigToAgencyAgentsUseCase.name)
    private readonly logger: PinoLogger,
    private readonly stepRepository: StepRepository,
    private readonly agentRepository: AgentRepository,
    private readonly updateAgentUseCase: UpdateAgentUseCase,
  ) {}

  async execute(input: { agencyId: UUID; sourceAgentId: UUID }): Promise<{ updatedAgentIds: UUID[] }> {
    this.logger.info(`Applying model config from agent ${input.sourceAgentId} to agency ${input.agencyId}`);

    const sourceAgent = await this.agentRepository.findAgentById(input.sourceAgentId);
    const steps = await this.stepRepository.findByAgency(input.agencyId);
    const agencyAgentIds = new Set(steps.map((step) => step.agentId).filter((agentId): agentId is UUID => Boolean(agentId)));
    if (!agencyAgentIds.has(input.sourceAgentId)) {
      throw new BadRequestException(`Agent ${input.sourceAgentId} is not assigned to any step in agency ${input.agencyId}`);
    }

    const targetAgentIds = [...agencyAgentIds].filter((agentId) => agentId !== input.sourceAgentId);

    const updatedAgentIds: UUID[] = [];
    for (const agentId of targetAgentIds) {
      await this.updateAgentUseCase.execute(agentId, {
        modelId: sourceAgent.model?.id ?? null,
        fallbackModelIds: sourceAgent.fallbackModelIds ?? [],
        executionSequence: sourceAgent.executionSequence ?? [],
      });
      updatedAgentIds.push(agentId);
    }

    this.logger.info(`Applied model config to ${updatedAgentIds.length} agents in agency ${input.agencyId}`);
    return { updatedAgentIds };
  }
}
