import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import type { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';

export abstract class AgentContract {
  abstract queryAgentById(id: string): Promise<AgentEntity & { model: ModelEntity | null }>;
}
