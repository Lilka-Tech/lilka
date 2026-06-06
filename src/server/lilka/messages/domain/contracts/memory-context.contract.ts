import type { UUID } from '@/server/shared/types/uuid';

export abstract class MemoryContextContract {
  abstract buildContext(input: {
    agentId: UUID;
    projectId?: UUID | null;
    agencyId?: UUID | null;
    conversationId?: UUID | null;
    query: string;
  }): Promise<string>;
}
