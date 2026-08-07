import { DeepPartial } from 'typeorm';
import type { UUID } from '@/server/shared/types/uuid';
import { AgentEntity } from '../entities/agent.entity';

export abstract class AgentRepository {
  abstract findAllAgents(): Promise<AgentEntity[]>;
  abstract findByProjectId(projectId: UUID): Promise<AgentEntity[]>;
  abstract findAgentById(id: UUID): Promise<AgentEntity>;
  abstract findAgentsByIds(ids: UUID[]): Promise<AgentEntity[]>;
  abstract createAgent(agent: DeepPartial<AgentEntity>): Promise<AgentEntity>;
  abstract deleteAgent(id: UUID): Promise<AgentEntity>;
  abstract updateAgent(id: UUID, data: DeepPartial<AgentEntity>): Promise<AgentEntity>;
}
