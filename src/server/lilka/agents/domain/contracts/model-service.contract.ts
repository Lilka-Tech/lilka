import type { UUID } from '@/server/shared/types/uuid';
import type { AgentEntity } from '../entities/agent.entity';

export abstract class ModelServiceContract {
  abstract findById(id: UUID): Promise<AgentEntity>;
}
