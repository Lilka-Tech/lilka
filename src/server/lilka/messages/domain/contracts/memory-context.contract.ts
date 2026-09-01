import type { UUID } from '@/server/shared/types/uuid';
import type { MemoryContextBundle } from '@/server/lilka/memories/domain/services/memory-context.types';

export abstract class MemoryContextContract {
  abstract buildContext(input: { userProfileId?: string | null; projectId?: UUID | null; conversationId?: UUID | null; query: string }): Promise<MemoryContextBundle>;
}
