import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { AgentScopeType } from '@/server/shared/enums/agents/agent-scope-type.enum';
import { runSerializedManagerTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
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

  async validate(scopeProjectId: UUID | null | undefined, labIds: UUID[], scopeType?: AgentScopeType): Promise<UUID[]> {
    const uniqueIds = [...new Set(labIds)];
    if ((!scopeProjectId || (scopeType !== undefined && scopeType !== AgentScopeType.PROJECT)) && uniqueIds.length > 0) {
      throw new BadRequestException('Knowledge Labs can only be bound to project-scoped agents');
    }
    const labs = uniqueIds.length > 0 ? await this.labRepository.find({ where: { id: In(uniqueIds) } }) : [];
    if (labs.some((lab) => lab.isDefault)) {
      throw new BadRequestException('The built-in Project Index is managed automatically and cannot be bound as a Knowledge Lab');
    }
    if (labs.length !== uniqueIds.length || labs.some((lab) => lab.projectId !== scopeProjectId || lab.status !== 'active')) {
      throw new BadRequestException('Every Knowledge Lab must be active and exist in the agent project');
    }
    return uniqueIds;
  }

  async replace(agent: Pick<AgentEntity, 'id' | 'scopeProjectId' | 'scopeType'>, labIds: UUID[], createdBy = 'user'): Promise<void> {
    const uniqueIds = await this.validate(agent.scopeProjectId, labIds, agent.scopeType);

    await this.persist(agent.id, uniqueIds, createdBy);
  }

  async replaceWithScope(agentId: UUID, scopeProjectId: UUID | null | undefined, scopeType: AgentScopeType, labIds: UUID[], createdBy = 'user'): Promise<void> {
    const uniqueIds = await this.validate(scopeProjectId, labIds, scopeType);

    await runSerializedManagerTransaction(this.bindingRepository.manager, async (manager) => {
      const repository = manager.getRepository(AgentKnowledgeLabBindingEntity);
      await repository.delete({ agentId });
      if (uniqueIds.length > 0) {
        await repository.save(uniqueIds.map((labId) => repository.create({ agentId, labId, createdBy })));
      }
      await manager.getRepository(AgentEntity).update(agentId, { scopeProjectId: scopeProjectId ?? null, scopeType, knowledgeLabIds: uniqueIds });
    });
  }

  private async persist(agentId: UUID, uniqueIds: UUID[], createdBy: string): Promise<void> {
    await runSerializedManagerTransaction(this.bindingRepository.manager, async (manager) => {
      const repository = manager.getRepository(AgentKnowledgeLabBindingEntity);
      await repository.delete({ agentId });
      if (uniqueIds.length > 0) {
        await repository.save(uniqueIds.map((labId) => repository.create({ agentId, labId, createdBy })));
      }
      // Transitional mirror for older callers; bindings are authoritative.
      await manager.getRepository(AgentEntity).update(agentId, { knowledgeLabIds: uniqueIds });
    });
  }
}
