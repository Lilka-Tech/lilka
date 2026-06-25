import { Injectable, NotFoundException } from '@nestjs/common';
import { AgentRepository } from '@/server/lilka/agents/domain/repositories/agent.repository';
import { ProjectRepository } from '../repositories/project.repository';
import type { UUID } from '@/server/shared/types/uuid';

export interface ProjectProviderOutput {
  id: string;
  name: string;
  baseUrl: string;
  needsApiKey: boolean;
}

@Injectable()
export class QueryProjectProvidersUseCase {
  constructor(
    private readonly projectRepository: ProjectRepository,
    private readonly agentRepository: AgentRepository,
  ) {}

  async execute(projectId: string): Promise<ProjectProviderOutput[]> {
    const project = await this.projectRepository.findById(projectId as UUID);
    if (!project?.linkedAgentIds?.length) return [];

    // Replacing N+1 with findByIds if available, or just keeping logic here but properly abstracted
    // First, let's ensure agentRepository has findAgentsByIds or fall back to Promise.all temporarily
    // until we refactor AgentRepository completely.
    const agents = await this.agentRepository.findAgentsByIds
      ? await this.agentRepository.findAgentsByIds(project.linkedAgentIds as UUID[])
      : await Promise.all(
          project.linkedAgentIds.map((agentId) =>
            this.agentRepository.findAgentById(agentId as UUID).catch(() => null)
          )
        );

    const providerMap = new Map<string, ProjectProviderOutput>();
    for (const agent of agents) {
      if (!agent) continue;
      const provider = agent.model?.provider;
      if (provider && !providerMap.has(provider.id)) {
        providerMap.set(provider.id, {
          id: provider.id,
          name: provider.name,
          baseUrl: provider.baseUrl,
          needsApiKey: !provider.apiKey,
        });
      }
    }

    return [...providerMap.values()];
  }
}
