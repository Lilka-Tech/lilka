import { Inject, Injectable } from '@nestjs/common';
import { QueryAgentByIdUseCase } from '@/server/lilka/agents/domain/use-cases/query-agent-by-id.use-case';
import { AgentLookupContract } from '../../domain/contracts/agent-lookup.contract';
import type { AgentDetails } from '../../domain/types/agent-details.type';

@Injectable()
export class AgentLookupAdapter extends AgentLookupContract {
  constructor(
    @Inject(QueryAgentByIdUseCase) private readonly queryAgentByIdUseCase: QueryAgentByIdUseCase,
  ) {
    super();
  }

  async queryAgentById(id: string): Promise<AgentDetails | null> {
    const agent = await this.queryAgentByIdUseCase.execute(id);
    if (!agent) return null;
    const model = agent.model
      ? {
          name: agent.model.name,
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
