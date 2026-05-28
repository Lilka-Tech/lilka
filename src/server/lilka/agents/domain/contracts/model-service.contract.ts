import type { UUID } from 'node:crypto';
import type { AgentEntity } from '../entities/agent.entity';

export abstract class ModelServiceContract {
  abstract findById(id: UUID): Promise<AgentEntity>;
}
