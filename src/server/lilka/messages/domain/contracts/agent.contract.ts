import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import type { Result } from '@/server/shared/types/result-helper.type';

export abstract class AgentContract {
  abstract queryAgentById(id: string): Promise<Result<AgentEntity>>;
}
