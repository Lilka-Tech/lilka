import type { UUID } from '@/server/shared/types/uuid';
export interface KnowledgeCitationReference {
  chunkId: UUID;
  sourceId: UUID;
  sourceVersionId: UUID;
  location: Record<string, unknown> | null;
}

export interface KnowledgeCitationValidation {
  valid: KnowledgeCitationReference[];
  invalid: KnowledgeCitationReference[];
}
