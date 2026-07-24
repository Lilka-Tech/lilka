import { Injectable } from '@nestjs/common';
import { AgentRepository } from '@/server/lilka/agents/domain/repositories/agent.repository';
import type { AiModelConfig } from '@/server/shared/types/ai-provider.type';
import { type MemoryManagementConfig, MemoryManagementConfigContract } from '../../domain/contracts/memory-management-ai.contract';

type AgentModel = {
  id?: string;
  name: string;
  provider?: { name?: string; apiKey?: string; baseUrl?: string; authFields?: unknown[] } | null;
};

@Injectable()
export class MemoryManagerConfigAdapter implements MemoryManagementConfigContract {
  constructor(private readonly agentRepository: AgentRepository) {}

  async query(): Promise<MemoryManagementConfig | null> {
    const agents = await this.agentRepository.findAllAgents();
    const agent = agents.find((a) => a.type === 'system' || a.name === 'Assistente Geral') ?? agents[0];
    if (!agent?.systemPrompt) return null;

    const model = agent.model ?? agents.find((a) => a.name === 'Assistente Geral' && a.model)?.model ?? agents.find((a) => a.model)?.model;
    if (!model) return null;

    return {
      agentId: agent.id,
      model: this.toModelConfig(model as AgentModel),
      fallbackModels: this.resolveFallbackModels(model as AgentModel, [
        ...(agent.fallbackModels ?? []),
        agents.find((a) => a.name === 'Assistente Geral' && a.model)?.model,
        ...agents.map((a) => a.model),
      ]).map((fallbackModel) => this.toModelConfig(fallbackModel as AgentModel)),
      systemPrompt: agent.systemPrompt,
      temperature: agent.temperature,
      reasoningEffort: agent.reasoningEffort,
    };
  }

  private resolveFallbackModels(primaryModel: AgentModel, fallbackModels: Array<AgentModel | null | undefined>): AgentModel[] {
    const primaryKey = this.modelKey(primaryModel);
    const seen = new Set([primaryKey]);
    return fallbackModels.filter((model): model is AgentModel => {
      if (!model) return false;
      const key = this.modelKey(model);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }

  private modelKey(model: AgentModel): string {
    return model.id ?? `${model.provider?.name ?? ''}:${model.name}`;
  }

  private toModelConfig(model: AgentModel): AiModelConfig {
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
