import type { Result } from '@/server/shared/types/result-helper.type';
import type { AgentEntity } from '../entities/agent.entity';

export abstract class AgentServiceContract {
  abstract findById(id: string): Promise<Result<AgentEntity>>;
  abstract findAll(): Promise<Result<AgentEntity[]>>;
  abstract create(data: { name: string; description: string; systemPrompt: string }): Promise<Result<AgentEntity>>;
  abstract update(id: string, data: { name?: string; description?: string; systemPrompt?: string }): Promise<Result<AgentEntity | null>>;
  abstract delete(id: string): Promise<Result<void>>;
}
