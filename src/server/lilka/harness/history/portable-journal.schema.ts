import { z } from 'zod';

export const PORTABLE_JOURNAL_SCHEMA_VERSION = 1 as const;
export const PORTABLE_JOURNAL_MAX_RECORD_BYTES = 256 * 1024;

const PortableReferenceSchema = z.string().trim().min(1).max(512);
const PortableTimestampSchema = z.iso.datetime({ offset: true });

export const PortableJournalKindSchema = z.enum(['message', 'trace', 'task-comment', 'task-event', 'supersession']);
export type PortableJournalKind = z.infer<typeof PortableJournalKindSchema>;

export const PortableAuthorSchema = z
  .object({
    kind: z.enum(['user', 'assistant', 'agent', 'system', 'tool']),
    ref: PortableReferenceSchema.optional(),
    name: z.string().trim().min(1).max(200).optional(),
  })
  .strict();

export const PortableJournalRecordSchema = z
  .object({
    schemaVersion: z.literal(PORTABLE_JOURNAL_SCHEMA_VERSION),
    kind: PortableJournalKindSchema,
    id: z.uuid(),
    aggregateId: PortableReferenceSchema,
    aggregateGeneration: z.number().int().positive().default(1),
    sequence: z.number().int().positive(),
    occurredAt: PortableTimestampSchema,
    author: PortableAuthorSchema,
    payload: z.record(z.string(), z.unknown()),
    supersedes: z.uuid().optional(),
    contentDigest: z.string().regex(/^sha256:[a-f0-9]{64}$/),
  })
  .strict()
  .superRefine((record, context) => {
    if (record.kind === 'supersession' && !record.supersedes)
      context.addIssue({
        code: 'custom',
        path: ['supersedes'],
        message: 'Supersession records require a supersedes reference',
      });
    if (record.supersedes === record.id)
      context.addIssue({
        code: 'custom',
        path: ['supersedes'],
        message: 'A record cannot supersede itself',
      });
  });

export type PortableJournalRecord = z.infer<typeof PortableJournalRecordSchema>;

export const PortableJournalCursorSchema = z
  .object({
    schemaVersion: z.literal(1),
    byteOffset: z.number().int().nonnegative(),
    lastSequence: z.number().int().nonnegative(),
    prefixDigest: z.string().regex(/^sha256:[a-f0-9]{64}$/),
    fileIdentity: z.string().min(1).max(512),
    updatedAt: PortableTimestampSchema,
  })
  .strict();

export type PortableJournalCursor = z.infer<typeof PortableJournalCursorSchema>;

export interface PortableJournalReadResult {
  mode: 'tail' | 'rebuild';
  recordsRead: number;
  cursor: PortableJournalCursor;
}
