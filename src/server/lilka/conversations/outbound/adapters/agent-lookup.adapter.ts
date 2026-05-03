import { Injectable } from '@nestjs/common';
import { QueryAgentByIdUseCase } from '@/server/lilka/agents/domain/use-cases/query-agent-by-id.use-case';
import { AgentLookupContract } from '../../domain/contracts/agent-lookup.contract';
import type { AgentDetails } from '../../domain/dtos/conversation.dto';

@Injectable()
export class AgentLookupAdapter implements AgentLookupContract {
  constructor(private readonly queryAgentByIdUseCase: QueryAgentByIdUseCase) {}

  async queryAgentById(id: string): Promise<AgentDetails | null> {
    const [agent, error] = await this.queryAgentByIdUseCase.execute(id);
    if (error || !agent) return null;
    const model = agent.model
      ? {
          name: agent.model.name,
          pricePerMTokensIn: agent.model.pricePerMTokensIn ?? null,
          pricePerMTokensOut: agent.model.pricePerMTokensOut ?? null,
          provider: agent.model.provider
            ? {
                name: agent.model.provider.name,
                apiKey: agent.model.provider.apiKey,
                baseUrl: agent.model.provider.baseUrl,
              }
            : undefined,
        }
      : null;
    return {
      id: agent.id,
      systemPrompt: agent.systemPrompt,
      model,
      temperature: agent.temperature ?? null,
      maxTokens: agent.maxTokens ?? null,
      topP: agent.topP ?? null,
      presencePenalty: agent.presencePenalty ?? null,
      frequencyPenalty: agent.frequencyPenalty ?? null,
    };
  }
}
