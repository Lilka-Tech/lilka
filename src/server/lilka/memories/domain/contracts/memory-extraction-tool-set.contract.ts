import type { MemoryScopeType } from '@/server/shared/enums/memories/memory-scope-type.enum';
import type { UUID } from '@/server/shared/types/uuid';

export type MemoryExtractionChangeType = 'memory-created' | 'memory-updated' | 'memory-deleted' | 'profile-updated';

export type MemoryExtractionChange = {
  type: MemoryExtractionChangeType;
  id?: UUID | string | null;
  title?: string | null;
  scopeType?: MemoryScopeType | null;
  scopeId?: UUID | string | null;
};

export type MemoryExtractionScope = {
  scopeType: MemoryScopeType;
  scopeId?: UUID | null;
  label: string;
  reason: string;
};

export type MemoryExtractionToolSetInput = {
  conversationId: UUID;
  agentId?: UUID | null;
  agencyId?: UUID | null;
  projectId?: UUID | null;
  scopes: MemoryExtractionScope[];
};

export type MemoryExtractionToolSet = {
  tools: unknown;
  changes: MemoryExtractionChange[];
};

export abstract class MemoryExtractionToolSetContract {
  abstract build(input: MemoryExtractionToolSetInput): Promise<MemoryExtractionToolSet>;
}
