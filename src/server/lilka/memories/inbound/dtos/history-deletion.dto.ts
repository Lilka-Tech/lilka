import { z } from 'zod';

export const RequestHistoryDeletionSchema = z
  .object({ sourceIds: z.array(z.string().uuid()).min(1).max(100), acknowledgeIncompleteErasure: z.literal(true) })
  .strict();
export const HistoryDeletionIdSchema = z.object({ id: z.string().uuid() }).strict();
export const HistoryDeletionPageSchema = z.object({ offset: z.number().int().min(0).max(100000).default(0) }).strict();
export const ReassessHistoryDeletionSchema = z
  .object({ id: z.string().uuid(), operationId: z.string().uuid(), acknowledgeModelProcessing: z.literal(true) })
  .strict();
export const ReassessHistoryDeletionResponseSchema = z.object({ batchId: z.string().uuid(), processed: z.number().int().nonnegative() }).strict();
export const HistoryDeletionResponseSchema = z.object({
  id: z.string().uuid(),
  state: z.enum(['pending', 'local-removed', 'provider-pending', 'completed']),
  sourceCount: z.number().int(),
  chronicleCount: z.number().int(),
  createdAt: z.string(),
  updatedAt: z.string(),
  errorCode: z.string().nullable(),
  completeErasureVerified: z.literal(false),
  executionCleanup: z
    .object({
      state: z.enum(['pending', 'waiting', 'processed']),
      checkpoints: z.number().int().nonnegative(),
      snapshots: z.number().int().nonnegative(),
      messages: z.number().int().nonnegative(),
      responses: z.number().int().nonnegative(),
      events: z.number().int().nonnegative(),
      tasks: z.number().int().nonnegative(),
      modelCalls: z.number().int().nonnegative(),
    })
    .nullable(),
  providers: z.array(
    z.object({
      operationId: z.string().uuid(),
      backend: z.string(),
      action: z.enum(['remove', 'reassess']),
      state: z.enum(['pending', 'unknown', 'logical-removed', 'verified', 'reassessed']),
      residuals: z.enum(['not-inspected', 'present', 'absent']),
      errorCode: z.string().nullable(),
      absenceVerifiedAt: z.string().nullable(),
      reassessmentBatchId: z.string().uuid().nullable(),
      checkpointEvidence: z
        .object({
          checkpoint: z.string().regex(/^[a-f0-9]{40}$/),
          inspectedAt: z.string().datetime(),
          commits: z.number().int().min(1).max(128),
          objects: z.number().int().min(1).max(512),
        })
        .nullable()
        .optional(),
      nativeCleanup: z
        .object({
          state: z.enum(['unknown', 'processed']),
          coverage: z.enum(['database', 'database-and-projection']).nullable(),
          verifiedAt: z.string().datetime().nullable(),
        })
        .nullable()
        .optional(),
      sqlCleanup: z
        .object({
          state: z.enum(['unknown', 'processed']),
          selectedVersions: z.number().int().min(1).max(128),
          reservedAt: z.string().datetime(),
          processedAt: z.string().datetime().nullable(),
        })
        .strict()
        .nullable()
        .optional(),
      walCleanup: z
        .object({ state: z.enum(['unknown', 'verified']), verifiedAt: z.string().nullable() })
        .nullable()
        .optional(),
    }),
  ),
});
export const HistoryDeletionListSchema = z.object({ items: z.array(HistoryDeletionResponseSchema), nextOffset: z.number().nullable() });
