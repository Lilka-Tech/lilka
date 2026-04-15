import type { Result } from '@/server/shared/helpers/result.helper';
import type { AgentEntity } from '../entities/agent.entity';

export abstract class AgentServiceContract {
  abstract findAll(): Promise<Result<AgentEntity[]>>;
  abstract findById(id: string): Promise<Result<AgentEntity>>;
  abstract create(data: Partial<AgentEntity>): Promise<Result<AgentEntity>>;
  abstract update(id: string, data: Partial<AgentEntity>): Promise<Result<AgentEntity>>;
  abstract delete(id: string): Promise<Result<void>>;
}
