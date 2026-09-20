import { createHash } from 'node:crypto';

type Metadata = Record<string, unknown>;

/** Canonical public content, independent of markdown formatting and private installation fields. */
export function conversationMetadataDigest(metadata: Metadata, includeRevision = true): string {
  const timestamp = (value: unknown) => {
    const raw = value instanceof Date ? value.toISOString() : String(value);
    return new Date(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/.test(raw) ? `${raw.replace(' ', 'T')}Z` : raw).toISOString();
  };
  return createHash('sha256')
    .update(
      JSON.stringify({
        id: metadata.id,
        title: metadata.title,
        kind: metadata.kind ?? 'agent',
        surface: metadata.surface,
        targetRef: metadata.targetRef ?? null,
        parentConversationRef: metadata.parentConversationRef ?? null,
        archived: Boolean(metadata.archived),
        createdAt: timestamp(metadata.createdAt),
        ...(includeRevision ? { updatedAt: timestamp(metadata.updatedAt) } : {}),
      }),
    )
    .digest('hex');
}

export interface ConversationMetadataWriteGuard {
  baselineDigest: string | null;
  dirty: boolean;
}

export class PortableConversationMetadataConflict extends Error {
  constructor(
    readonly sharedDigest: string,
    detail: string,
  ) {
    super(`Portable conversation metadata conflict: ${detail}`);
    this.name = 'PortableConversationMetadataConflict';
  }
}
