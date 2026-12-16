import { z } from 'zod';
import { CurationStageSchema } from '@/server/lilka/steps/domain/curation-stage';
import { MemoryStoreScopeSchema } from './memory-runtime.types';

export const CurationStageBindingsSchema = z
  .array(
    z
      .object({
        stepId: z.uuid(),
        agencyId: z.uuid(),
        stage: CurationStageSchema,
        agentId: z.uuid().optional(),
        modelId: z.uuid().optional(),
        stepName: z.string().max(300).optional(),
        allowedNextStepIds: z.array(z.uuid()).max(100).optional(),
        entryStepId: z.uuid().optional(),
        finalStepId: z.uuid().optional(),
        failStepId: z.uuid().optional(),
        systemPrompt: z.string().max(100000).optional(),
        description: z.string().max(24000).nullable().optional(),
        acpSnapshot: z
          .object({
            providerId: z.uuid(),
            configDigest: z.string().regex(/^[a-f0-9]{64}$/),
            options: z.record(z.string(), z.union([z.string(), z.boolean()])),
          })
          .strict()
          .optional(),
        modelSnapshot: z
          .object({
            providerId: z.uuid(),
            name: z.string(),
            openRouterId: z.string().nullable().optional(),
            contextWindow: z.number().nullable().optional(),
            supportsTools: z.boolean(),
            supportsStreaming: z.boolean(),
            inputModalities: z.array(z.string()).nullable().optional(),
            outputModalities: z.array(z.string()).nullable().optional(),
            interactionKind: z.enum(['generative', 'choice', 'embedding', 'transcription']),
          })
          .strict()
          .optional(),
        agentPromptDigest: z
          .string()
          .regex(/^[a-f0-9]{64}$/)
          .optional(),
      })
      .strict(),
  )
  .min(1)
  .max(1000)
  .refine((items) => new Set(items.map((item) => item.stepId)).size === items.length, 'Duplicate curation stage binding');
export type CurationStageBindings = z.infer<typeof CurationStageBindingsSchema>;

export const HistorySourceKindSchema = z.enum(['conversation', 'execution', 'computer-history', 'chronicle']);
export const HistoryPolicySchema = z
  .object({
    enabled: z.boolean().default(false),
    sampleSeconds: z.number().int().min(5).max(300).default(15),
    segmentSeconds: z.number().int().min(60).max(900).default(300),
    idleSeconds: z.number().int().min(60).max(3600).default(300),
    curationMinutes: z.number().int().min(5).max(1440).default(30),
    maxExecutionSeconds: z.number().int().min(30).max(3600).default(600),
    maxReadCalls: z.number().int().min(1).max(2000).default(200),
    maxReadTextCharacters: z.number().int().min(16000).max(10_000_000).default(1_000_000),
    maxReadImageBytes: z
      .number()
      .int()
      .min(0)
      .max(256 * 1024 * 1024)
      .default(16 * 1024 * 1024),
    screenshotDays: z.number().int().min(1).max(365).default(7),
    textDays: z.number().int().min(1).max(365).default(30),
    maxBytes: z
      .number()
      .int()
      .min(64 * 1024 * 1024)
      .max(100 * 1024 ** 3)
      .default(5 * 1024 ** 3),
    excludedApps: z.array(z.string().min(1).max(512)).max(200).default([]),
    excludedDomains: z.array(z.string().min(1).max(253)).max(200).default([]),
  })
  .strict()
  .superRefine((policy, ctx) => {
    if (policy.screenshotDays > policy.textDays)
      ctx.addIssue({
        code: 'custom',
        path: ['screenshotDays'],
        message: 'Screenshot retention cannot exceed text retention',
      });
  });

export const HistorySourceReferenceSchema = z
  .object({
    id: z.string().uuid(),
    kind: HistorySourceKindSchema,
    hash: z.string().regex(/^[a-f0-9]{64}$/),
    observedAt: z.string().datetime({ offset: true }),
    localDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  })
  .strict();

/** Authored by the server; never accepted as agency tool arguments. */
export const CurationAuthoritySchema = z
  .object({
    principalId: z.string().uuid(),
    target: z.discriminatedUnion('type', [MemoryStoreScopeSchema.options[0].strict(), MemoryStoreScopeSchema.options[1].strict()]),
    batchId: z.string().uuid(),
    policyVersion: z.number().int().positive(),
    deviceId: z.string().uuid().optional(),
    capturePolicyVersion: z.number().int().positive().optional(),
    /** Rotated by claim; binds a task to one reservation, never a future retry. */
    leaseToken: z.string().uuid().optional(),
    /** Captured at claim; later graph edits cannot expand this execution. */
    stageBindings: CurationStageBindingsSchema.optional(),
    /** Frozen engine run chosen by the authorized scope, never prompt authority. */
    engineRunId: z.string().uuid().optional(),
    /** Server-bound record reassessment; not an ordinary extraction write. */
    reassessment: z.object({ deletionId: z.string().uuid(), writeId: z.string().uuid() }).strict().optional(),
  })
  .strict()
  .superRefine((authority, ctx) => {
    if (authority.target.type === 'user' && authority.target.id !== authority.principalId) {
      ctx.addIssue({
        code: 'custom',
        path: ['target', 'id'],
        message: 'Personal curation must target its responsible principal',
      });
    }
  });

export type CurationAuthority = z.infer<typeof CurationAuthoritySchema>;
/** Schema-normalized equality: JSON property order is not an authority change.
 * Invalid/extra fields still fail closed rather than being silently dropped. */
export function sameCurationAuthority(left: unknown, right: unknown): boolean {
  const a = CurationAuthoritySchema.safeParse(left),
    b = CurationAuthoritySchema.safeParse(right);
  return a.success && b.success && JSON.stringify(a.data) === JSON.stringify(b.data);
}
export type HistoryPolicy = z.infer<typeof HistoryPolicySchema>;
export type HistorySourceReference = z.infer<typeof HistorySourceReferenceSchema>;

export type HistoryCaptureState = 'disabled' | 'capturing' | 'paused' | 'permission-required' | 'unavailable' | 'error';
export type CurationState = 'pending' | 'running' | 'completed' | 'partial' | 'failed' | 'unknown' | 'cancelled';

export type ProjectHistoryRule = {
  projectId: string;
  authorized: boolean;
  kind: 'app' | 'domain' | 'folder';
  value: string;
};
