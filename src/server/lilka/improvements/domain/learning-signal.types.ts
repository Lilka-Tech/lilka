import { z } from 'zod';
import { ImprovementTargetType } from '@/server/shared/enums/improvements/improvement-target-type.enum';

export const LearningEngineExecutionSchema = z
  .object({
    state: z.enum(['running', 'completed', 'failed']),
    draftId: z.string(),
    startedAt: z.string(),
    finishedAt: z.string().nullable(),
    durationMs: z.number().nonnegative(),
    errorCode: z.string().nullable(),
  })
  .strict();
export const LearningRuntimeStatusSchema = z
  .object({
    queued: z.number(),
    running: z.number(),
    failed: z.number(),
    oldestQueuedAt: z.string().nullable(),
    replay: z.object({ lastAttemptAt: z.string().nullable(), lastSuccessAt: z.string().nullable(), lastErrorCode: z.string().nullable() }).strict(),
  })
  .strict();

/** Diagnoses are model output, never identity or a grant of authority. */
export const LearningSignalInputSchema = z
  .object({
    version: z.literal(1),
    category: z.enum(['preference', 'fact', 'procedure', 'behavior', 'flow', 'engine', 'clarification', 'no-op']),
    problem: z.string().min(1).max(4000),
    cause: z.object({ status: z.enum(['confirmed', 'hypothesis', 'unknown']), explanation: z.string().max(4000) }).strict(),
    sourceIds: z.array(z.string().uuid()).min(1).max(100),
    routes: z
      .array(
        z
          .object({
            targetType: z.nativeEnum(ImprovementTargetType),
            targetId: z
              .string()
              .min(1)
              .max(200)
              .regex(/^[a-zA-Z0-9][a-zA-Z0-9_.:-]*$/)
              .nullable(),
            title: z.string().min(1).max(200),
            reason: z.string().min(1).max(4000),
            proposedChange: z.record(z.string(), z.unknown()),
            validationPlan: z.string().min(1).max(8000),
            dependsOn: z.array(z.number().int().nonnegative()).max(10).default([]),
          })
          .strict(),
      )
      .max(10),
  })
  .strict()
  .superRefine((signal, context) => {
    if (['no-op', 'clarification'].includes(signal.category) && signal.routes.length)
      context.addIssue({ code: 'custom', message: 'No-op and clarification cannot mutate resources' });
    for (const [index, route] of signal.routes.entries()) {
      if (
        route.targetId &&
        ![ImprovementTargetType.MEMORY_ENGINE, ImprovementTargetType.MEMORY].includes(route.targetType) &&
        !z.string().uuid().safeParse(route.targetId).success
      )
        context.addIssue({ code: 'custom', path: ['routes', index, 'targetId'], message: 'Resource target requires a UUID' });
      if (route.dependsOn.some((dependency) => dependency >= index))
        context.addIssue({ code: 'custom', message: 'Dependencies must reference earlier routes' });
    }
  });
export type LearningSignalInput = z.infer<typeof LearningSignalInputSchema>;
export type LearningSignal = {
  id: string;
  version: 1;
  batchId: string;
  runId: string;
  principalId: string;
  scope: { type: 'user' | 'project'; id: string };
  extractionScope?: { type: 'user' | 'project'; id: string };
  sharedConversationProjectId?: string;
  episodeKey: string;
  engineRevision: number;
  sourceHashes: Record<string, string>;
  fingerprint: string;
  input: LearningSignalInput;
  state: 'pending' | 'awaiting-resolution' | 'proposed' | 'no-op' | 'failed';
  preparedRoutes?: Record<string, { targetId: string; proposedChange: Record<string, unknown>; metadata: Record<string, unknown> }>;
  engineExecution?: z.infer<typeof LearningEngineExecutionSchema>;
  attempts?: number;
  proposalIds: string[];
  errorCode: string | null;
  createdAt: string;
};

export const LearningSignalSchema = z
  .object({
    id: z.string().uuid(),
    version: z.literal(1),
    batchId: z.string(),
    runId: z.string(),
    principalId: z.string(),
    scope: z.object({ type: z.enum(['user', 'project']), id: z.string() }).strict(),
    extractionScope: z
      .object({ type: z.enum(['user', 'project']), id: z.string() })
      .strict()
      .optional(),
    sharedConversationProjectId: z.string().uuid().optional(),
    episodeKey: z.string(),
    engineRevision: z.number().int(),
    sourceHashes: z.record(z.string(), z.string()),
    fingerprint: z.string(),
    input: LearningSignalInputSchema,
    state: z.enum(['pending', 'awaiting-resolution', 'proposed', 'no-op', 'failed']),
    preparedRoutes: z
      .record(
        z.string(),
        z.object({ targetId: z.string(), proposedChange: z.record(z.string(), z.unknown()), metadata: z.record(z.string(), z.unknown()) }).strict(),
      )
      .optional(),
    engineExecution: LearningEngineExecutionSchema.optional(),
    attempts: z.number().int().nonnegative().optional(),
    proposalIds: z.array(z.string()),
    errorCode: z.string().nullable(),
    createdAt: z.string(),
  })
  .strict();
