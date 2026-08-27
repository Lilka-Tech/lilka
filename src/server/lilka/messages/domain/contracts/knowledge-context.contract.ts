import type { UUID } from '@/server/shared/types/uuid';

export abstract class KnowledgeContextContract {
  abstract buildContext(input: { agentId: UUID; projectId?: UUID | null; query: string }): Promise<string>;
}
