import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import type { UUID } from '@/server/shared/types/uuid';
import { AgentKnowledgeLabBindingEntity } from '../entities/agent-knowledge-lab-binding.entity';
import { KnowledgeLabEntity } from '../entities/knowledge-lab.entity';

@Injectable()
export class AgentKnowledgeLabBindingService {
  constructor(
    @InjectRepository(AgentKnowledgeLabBindingEntity)
    private readonly bindingRepository: Repository<AgentKnowledgeLabBindingEntity>,
    @InjectRepository(KnowledgeLabEntity)
    private readonly labRepository: Repository<KnowledgeLabEntity>,
  ) {}

  async replace(agent: Pick<AgentEntity, 'id' | 'scopeProjectId'>, labIds: UUID[], createdBy = 'user'): Promise<void> {
    const uniqueIds = [...new Set(labIds)];
    if (!agent.scopeProjectId && uniqueIds.length > 0) {
      throw new BadRequestException('Knowledge Labs can only be bound to project-scoped agents');
    }
    const labs = uniqueIds.length > 0 ? await this.labRepository.find({ where: { id: In(uniqueIds) } }) : [];
    if (labs.length !== uniqueIds.length || labs.some((lab) => lab.projectId !== agent.scopeProjectId)) {
      throw new BadRequestException('Every Knowledge Lab must exist in the agent project');
    }

    await this.bindingRepository.manager.transaction(async (manager) => {
      const repository = manager.getRepository(AgentKnowledgeLabBindingEntity);
      await repository.delete({ agentId: agent.id });
      if (uniqueIds.length > 0) {
        await repository.save(uniqueIds.map((labId) => repository.create({ agentId: agent.id, labId, createdBy })));
      }
      // Transitional mirror for older callers; bindings are authoritative.
      await manager.getRepository(AgentEntity).update(agent.id, { knowledgeLabIds: uniqueIds });
    });
  }
}
