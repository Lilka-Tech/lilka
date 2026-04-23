import type { Result } from '@/server/shared/types/result-helper.type';
import type { AgentEntity } from '../entities/agent.entity';

type AgentModel = NonNullable<AgentEntity['model']>;

export abstract class ModelServiceContract {
  abstract findById(id: string): Promise<Result<AgentModel | null>>;
}
