import type { UUID } from '@/server/shared/types/uuid';

export abstract class MemoryContextContract {
  abstract buildContext(input: { userProfileId?: string | null; projectId?: UUID | null; conversationId?: UUID | null; query: string }): Promise<string>;
}
