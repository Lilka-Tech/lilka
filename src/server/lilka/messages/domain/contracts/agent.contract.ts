import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import type { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';

export type QueryAgentByIdOptions = {
  allowUnconfiguredModel?: boolean;
};

export abstract class AgentContract {
  abstract queryAgentById(id: string, options?: QueryAgentByIdOptions): Promise<AgentEntity & { model: ModelEntity | null }>;
}
