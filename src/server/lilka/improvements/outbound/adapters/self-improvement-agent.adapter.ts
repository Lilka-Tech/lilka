import { Injectable } from '@nestjs/common';
import { AgentRepository } from '@/server/lilka/agents/domain/repositories/agent.repository';
import type { AiModelConfig } from '@/server/shared/types/ai-provider.type';
import { type SelfImprovementAgent, SelfImprovementAgentContract } from '../../domain/contracts/self-improvement-agent.contract';
import { IMPROVEMENT_MANAGER_AGENT_NAME } from '../seed/self-improvement-agent.seed';

@Injectable()
export class SelfImprovementAgentAdapter implements SelfImprovementAgentContract {
  constructor(private readonly agentRepository: AgentRepository) {}

  async query(): Promise<SelfImprovementAgent | null> {
    const agents = await this.agentRepository.findAllAgents();
    const agent = agents.find((a) => a.name === IMPROVEMENT_MANAGER_AGENT_NAME);
    if (!agent || !agent.systemPrompt) return null;
    return agent as unknown as SelfImprovementAgent;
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
