import { z } from 'zod';
import { HistoryCaptureStatusSchema } from '@/server/shared/schemas/history-capture-status.schema';
import { ChronicleEntriesSchema } from '../../domain/chronicle-content';
import { HistoryPolicySchema, HistorySourceReferenceSchema } from '../../domain/history.types';

export const HistoryTargetSchema = z.object({ projectId: z.string().uuid().optional() }).strict();
const HistoryJournalCursorSchema = z.object({ traceId: z.string().uuid(), sequence: z.number().int().nonnegative() }).strict();
export const HistoryJournalInputSchema = HistoryTargetSchema.extend({ batchId: z.string().uuid(), cursor: HistoryJournalCursorSchema.optional() });
export const HistoryJournalOutputSchema = z.object({
  events: z
    .array(
      z.object({
        id: z.string().uuid(),
        traceId: z.string().uuid(),
        taskId: z.string().uuid(),
        sequence: z.number().int(),
        type: z.string(),
        occurredAt: z.string(),
      }),
    )
    .max(50),
  nextCursor: HistoryJournalCursorSchema.nullable(),
});
export const ReauthorizeHistoryBatchSchema = z.object({ id: z.string().uuid(), acknowledgeCurrentPolicy: z.literal(true) }).strict();
export const HistoryOverviewTargetSchema = HistoryTargetSchema.extend({ offset: z.number().int().min(0).max(100000).optional() });
export const HistoryRuleSchema = z
  .object({ projectId: z.string().uuid(), authorized: z.literal(true), kind: z.enum(['app', 'domain', 'folder']), value: z.string().min(1).max(1024) })
  .strict();
export const ConfigureHistorySchema = HistoryTargetSchema.extend({
  policy: HistoryPolicySchema.optional(),
  chroniclesEnabled: z.boolean().optional(),
  chronicleModelId: z.string().uuid().nullable().optional(),
  trainingDataConsent: z.boolean().optional(),
  rules: z.array(HistoryRuleSchema).max(200).optional(),
  processingDisclosureAccepted: z.boolean().default(false),
});
export const HistorySettingResponseSchema = z.object({
  id: z.string(),
  scopeType: z.enum(['user', 'project']),
  scopeId: z.string(),
  deviceId: z.string(),
  chroniclesEnabled: z.boolean(),
  chronicleModelId: z.string().uuid().nullable().optional(),
  trainingDataConsent: z.boolean(),
  trainingDataConsentUpdatedAt: z.string().nullable(),
  policy: HistoryPolicySchema,
  rules: z.array(HistoryRuleSchema),
  version: z.number(),
  captureState: z.string().nullable(),
  lastCaptureAt: z.string().nullable(),
  lastProcessedAt: z.string().nullable(),
  enabledAfter: z.string(),
});
export const HistoryOverviewSchema = z.object({
  captureStatuses: z
    .array(HistoryCaptureStatusSchema.extend({ receivedAt: z.string() }))
    .max(20)
    .default([]),
  deliveryGaps: z.array(z.object({ sessionId: z.string(), missingCount: z.number().int().nonnegative(), updatedAt: z.string() })),
  seedReviews: z.array(z.object({ targetType: z.enum(['agent', 'agency']), targetId: z.string(), seedVersion: z.string(), updatedAt: z.string() })),
  offset: z.number(),
  nextOffset: z.number().nullable(),
  setting: HistorySettingResponseSchema,
  automation: z.object({
    triggerId: z.string().nullable(),
    active: z.boolean(),
    memoryEnabled: z.boolean(),
    chroniclesEnabled: z.boolean(),
    canProcess: z.boolean(),
    reassessmentPending: z.boolean().default(false),
    frequencyMinutes: z.number(),
    linkedRules: z.array(HistoryRuleSchema),
  }),
  chronicles: z.array(
    z.object({
      id: z.string(),
      localDate: z.string(),
      revision: z.number(),
      summary: z.string(),
      entries: ChronicleEntriesSchema.nullable(),
      sources: z.array(HistorySourceReferenceSchema),
      evidence: z.array(z.object({ id: z.string(), state: z.enum(['available', 'expired', 'deleted', 'unavailable']), hasScreenshot: z.boolean() })),
      batchId: z.string(),
      taskId: z.string(),
      agencyVersion: z.string(),
      promptVersion: z.string(),
      createdAt: z.string(),
    }),
  ),
  sources: z.array(
    z.object({ id: z.string(), kind: z.string(), state: z.string(), observedAt: z.string(), localDate: z.string(), hasScreenshot: z.boolean() }),
  ),
  batches: z.array(
    z.object({ id: z.string(), purpose: z.string(), state: z.string(), attempts: z.number(), createdAt: z.string(), errorCode: z.string().nullable() }),
  ),
});
export const RunHistoryResponseSchema = z.object({ processed: z.number() });
export const HistorySourceIdSchema = z.object({ id: z.string().uuid() }).strict();
export const ReadHistoryResponseSchema = z.object({
  state: z.string(),
  text: z.string().nullable(),
  screenshot: z.object({ mimeType: z.literal('image/png'), data: z.string() }).nullable(),
});
export type ConfigureHistoryInput = z.infer<typeof ConfigureHistorySchema>;
export type HistoryTarget = z.infer<typeof HistoryTargetSchema>;
export const HistoryStorageInputSchema = z.object({}).strict();
export const HistoryStorageUsageSchema = z.discriminatedUnion('state', [
  z
    .object({
      state: z.literal('measured'),
      bytes: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
      files: z.number().int().nonnegative().max(1_000_000),
      observedAt: z.string().datetime(),
      atomic: z.literal(false),
    })
    .strict(),
  z.object({ state: z.literal('unavailable') }).strict(),
]);
