import { Injectable } from '@nestjs/common';
import { AgentRepository } from '@/server/lilka/agents/domain/repositories/agent.repository';
import { MEMORY_MANAGER_AGENT_NAME } from '@/server/lilka/agents/outbound/seed/memory-manager-agent.seed';
import type { AiModelConfig } from '@/server/shared/types/ai-provider.type';
import { type MemoryManagementConfig, MemoryManagementConfigContract } from '../../domain/contracts/memory-management-ai.contract';

type MemoryManagerModel = {
  id?: string;
  name: string;
  provider?: { name?: string; apiKey?: string; baseUrl?: string; authFields?: unknown[] } | null;
};

@Injectable()
export class MemoryManagerConfigAdapter implements MemoryManagementConfigContract {
  constructor(private readonly agentRepository: AgentRepository) {}

  async query(): Promise<MemoryManagementConfig | null> {
    const agents = await this.agentRepository.findAllAgents();
    const memoryManager = agents.find((agent) => agent.name === MEMORY_MANAGER_AGENT_NAME);
    if (!memoryManager?.systemPrompt) return null;

    const model =
      memoryManager.model ?? agents.find((agent) => agent.name === 'Assistente Geral' && agent.model)?.model ?? agents.find((agent) => agent.model)?.model;
    if (!model) return null;

    return {
      agentId: memoryManager.id,
      model: this.toModelConfig(model as MemoryManagerModel),
      fallbackModels: this.resolveFallbackModels(model as MemoryManagerModel, [
        ...(memoryManager.fallbackModels ?? []),
        agents.find((agent) => agent.name === 'Assistente Geral' && agent.model)?.model,
        ...agents.map((agent) => agent.model),
      ]).map((fallbackModel) => this.toModelConfig(fallbackModel as MemoryManagerModel)),
      systemPrompt: memoryManager.systemPrompt,
      temperature: memoryManager.temperature,
      reasoningEffort: memoryManager.reasoningEffort,
    };
  }

  private resolveFallbackModels(primaryModel: MemoryManagerModel, fallbackModels: Array<MemoryManagerModel | null | undefined>): MemoryManagerModel[] {
    const primaryKey = this.modelKey(primaryModel);
    const seen = new Set([primaryKey]);
    return fallbackModels.filter((model): model is MemoryManagerModel => {
      if (!model) return false;
      const key = this.modelKey(model);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }

  private modelKey(model: MemoryManagerModel): string {
    return model.id ?? `${model.provider?.name ?? ''}:${model.name}`;
  }

  private toModelConfig(model: MemoryManagerModel): AiModelConfig {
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
