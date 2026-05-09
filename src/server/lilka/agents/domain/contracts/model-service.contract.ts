import type { AgentEntity } from '../entities/agent.entity';

export abstract class ModelServiceContract {
  abstract findById(id: string): Promise<AgentEntity>;
}
