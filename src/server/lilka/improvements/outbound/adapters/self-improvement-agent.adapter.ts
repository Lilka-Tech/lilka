import { Injectable } from '@nestjs/common';
import { AgentRepository } from '@/server/lilka/agents/domain/repositories/agent.repository';
import type { AiModelConfig } from '@/server/shared/types/ai-provider.type';
import { type SelfImprovementAgent, SelfImprovementAgentContract } from '../../domain/contracts/self-improvement-agent.contract';
import { SELF_IMPROVEMENT_AGENT_NAME } from '../seed/self-improvement-agent.seed';

@Injectable()
export class SelfImprovementAgentAdapter implements SelfImprovementAgentContract {
  constructor(private readonly agentRepository: AgentRepository) {}

  async query(): Promise<SelfImprovementAgent | null> {
    const agents = await this.agentRepository.findAllAgents();
    return agents.find((agent) => agent.name === SELF_IMPROVEMENT_AGENT_NAME) ?? null;
  }

  toModelConfig(model: NonNullable<SelfImprovementAgent['model']>): AiModelConfig {
    return {
      name: model.name,
      provider: {
        name: model.provider?.name ?? '',
        apiKey: model.provider?.apiKey ?? '',
        baseUrl: model.provider?.baseUrl ?? '',
        authFields: (model.provider?.authFields ?? []) as AiModelConfig['provider']['authFields'],
      },
    };
  }
}
