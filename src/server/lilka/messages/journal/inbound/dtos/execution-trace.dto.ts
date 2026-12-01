import { z } from 'zod';

export const QueryExecutionTraceInputSchema = z.object({
  projectId: z.uuid(),
  traceId: z.uuid(),
});

const executionLocatorFields = {
  executionId: z.uuid().optional(),
  conversationId: z.uuid().optional(),
  taskId: z.uuid().optional(),
};

function requireExactlyOneLocator(value: { executionId?: string; conversationId?: string; taskId?: string }, context: z.RefinementCtx) {
  const count = [value.executionId, value.conversationId, value.taskId].filter(Boolean).length;
  if (count !== 1) context.addIssue({ code: 'custom', message: 'Informe exatamente um locator: executionId, conversationId ou taskId' });
}

export const ListExecutionRunsInputSchema = z
  .object({
    projectId: z.uuid(),
    conversationId: z.uuid().optional(),
    taskId: z.uuid().optional(),
    cursor: z.string().regex(/^\d+$/).optional(),
    limit: z.number().int().min(1).max(100).default(50),
  })
  .superRefine((value, context) => {
    if (Number(Boolean(value.conversationId)) + Number(Boolean(value.taskId)) !== 1) {
      context.addIssue({ code: 'custom', message: 'Informe exatamente conversationId ou taskId' });
    }
  });

export const ListExecutionEventsInputSchema = z
  .object({
    projectId: z.uuid(),
    ...executionLocatorFields,
    afterSequence: z.number().int().nonnegative().default(0),
    beforeSequence: z.number().int().positive().optional(),
    limit: z.number().int().min(1).max(500).default(100),
    types: z.array(z.string()).optional(),
    category: z.enum(['model', 'reasoning', 'tool', 'message', 'compaction', 'workflow', 'error', 'system']).optional(),
    modelCallId: z.uuid().optional(),
    search: z.string().trim().max(200).optional(),
  })
  .superRefine(requireExactlyOneLocator);

export const ExportExecutionEventsInputSchema = ListExecutionEventsInputSchema.extend({
  eventIds: z.array(z.uuid()).max(500).optional(),
});

const ExecutionTraceSchema = z.object({
  id: z.string(),
  projectId: z.string(),
  conversationId: z.string().nullable().optional(),
  agencyId: z.string().nullable().optional(),
  taskId: z.string().nullable().optional(),
  taskStepId: z.string().nullable().optional(),
  attempt: z.number().nullable().optional(),
  status: z.enum(['running', 'completed', 'failed', 'cancelled', 'abandoned']),
  schemaVersion: z.number(),
  completedAt: z.coerce.date().nullable().optional(),
  createdAt: z.coerce.date(),
  updatedAt: z.coerce.date(),
});

const TraceEventSchema = z.object({
  id: z.string(),
  traceId: z.string(),
  sequence: z.number(),
  type: z.string(),
  spanId: z.string().nullable().optional(),
  parentSpanId: z.string().nullable().optional(),
  actorType: z.string().nullable().optional(),
  actorId: z.string().nullable().optional(),
  source: z.string().nullable().optional(),
  sourceReference: z.string().nullable().optional(),
  payloadVersion: z.number(),
  payload: z.record(z.string(), z.unknown()).nullable().optional(),
  occurredAt: z.coerce.date(),
  ingestedAt: z.coerce.date().nullable().optional(),
  sourceOccurredAt: z.coerce.date().nullable().optional(),
  idempotencyKey: z.string().nullable().optional(),
  modelCallId: z.string().nullable().optional(),
  modelCallSequence: z.number().nullable().optional(),
  messageId: z.string().nullable().optional(),
  attemptId: z.string().nullable().optional(),
  stepId: z.string().nullable().optional(),
  stepVisitId: z.string().nullable().optional(),
  toolCallId: z.string().nullable().optional(),
  checkpointId: z.string().nullable().optional(),
  status: z.string().nullable().optional(),
  createdAt: z.coerce.date(),
});

const ContextSnapshotSchema = z.object({
  id: z.string(),
  traceId: z.string(),
  taskId: z.string().nullable().optional(),
  stepId: z.string().nullable().optional(),
  spanId: z.string().nullable().optional(),
  modelCallId: z.string().nullable().optional(),
  requestPreparedEventId: z.string().nullable().optional(),
  activeCheckpointId: z.string().nullable().optional(),
  logicalContextDigest: z.string().nullable().optional(),
  providerRequestDigest: z.string().nullable().optional(),
  transportCaptureLevel: z.enum(['logical_only', 'normalized_request', 'exact_transport']),
  schemaVersion: z.number(),
  context: z.record(z.string(), z.unknown()),
  bodyDigest: z.string().nullable().optional(),
  byteLength: z.number(),
  createdAt: z.coerce.date(),
});

const ContextCheckpointSchema = z.object({
  id: z.string(),
  ownerType: z.enum(['conversation', 'execution']),
  ownerId: z.string(),
  version: z.number(),
  previousCheckpointId: z.string().nullable().optional(),
  idempotencyKey: z.string(),
  reason: z.string(),
  status: z.enum(['completed', 'failed']),
  sourceReferences: z.array(z.string()),
  sourceStartReference: z.string().nullable().optional(),
  sourceEndReference: z.string().nullable().optional(),
  summary: z.string().nullable().optional(),
  retainedSourceReferences: z.array(z.string()),
  tokensBefore: z.number(),
  summaryTokens: z.number(),
  retainedTokens: z.number(),
  tokensAfter: z.number(),
  modelMetadata: z.record(z.string(), z.unknown()).nullable().optional(),
  policyVersion: z.string(),
  traceId: z.string().nullable().optional(),
  contextSnapshotId: z.string().nullable().optional(),
  traceEventId: z.string().nullable().optional(),
  modelCallId: z.string().nullable().optional(),
  resumeModelCallId: z.string().nullable().optional(),
  startedAt: z.coerce.date().nullable().optional(),
  completedAt: z.coerce.date().nullable().optional(),
  failedAt: z.coerce.date().nullable().optional(),
  failure: z.record(z.string(), z.unknown()).nullable().optional(),
  createdAt: z.coerce.date(),
});

const ResponsePartBatchSchema = z.object({
  id: z.string(),
  modelCallId: z.string(),
  messageId: z.string().nullable().optional(),
  partIndexStart: z.number(),
  partIndexEnd: z.number(),
  partCount: z.number(),
  bodyState: z.enum(['available', 'purged', 'unavailable']),
  parts: z
    .array(
      z.object({
        partIndex: z.number(),
        type: z.string(),
        occurredAt: z.coerce.date(),
        payload: z.record(z.string(), z.unknown()),
        toolCallId: z.string().nullable().optional(),
      }),
    )
    .nullable(),
});

export const ExecutionTraceDetailResponseSchema = z
  .object({
    trace: ExecutionTraceSchema,
    events: z.array(TraceEventSchema),
    snapshots: z.array(ContextSnapshotSchema),
    checkpoints: z.array(ContextCheckpointSchema),
    responsePartBatches: z.array(ResponsePartBatchSchema),
  })
  .nullable();

export const ExecutionEventsPageSchema = z
  .object({
    execution: ExecutionTraceSchema,
    events: z.array(TraceEventSchema),
    hasMore: z.boolean(),
    nextAfterSequence: z.number(),
    totalCount: z.number(),
    firstSequence: z.number().nullable(),
    lastSequence: z.number().nullable(),
    latestSequence: z.number(),
    gapDetected: z.boolean(),
    recoverySequence: z.number().nullable(),
    schemaVersion: z.number(),
  })
  .nullable();

export const ExecutionRunsSchema = z.object({
  runs: z.array(ExecutionTraceSchema),
  nextCursor: z.string().nullable(),
  totalCount: z.number(),
});

export const ExecutionEventDetailInputSchema = z.object({
  projectId: z.uuid(),
  executionId: z.uuid(),
  eventId: z.uuid(),
});

export const ExecutionEventDetailSchema = z
  .object({
    event: TraceEventSchema,
    responseBatch: z
      .object({
        id: z.string(),
        partIndexStart: z.number(),
        partIndexEnd: z.number(),
        partCount: z.number(),
        byteLength: z.number(),
        digest: z.string(),
        encoding: z.string(),
        schemaVersion: z.number(),
        firstOccurredAt: z.coerce.date(),
        lastOccurredAt: z.coerce.date(),
        body: z.unknown().nullable(),
        bodyState: z.enum(['available', 'purged', 'unavailable']),
        purgedAt: z.coerce.date().nullable().optional(),
        purgeReason: z.string().nullable().optional(),
      })
      .nullable(),
    modelCall: z.record(z.string(), z.unknown()).nullable(),
    checkpoint: z.record(z.string(), z.unknown()).nullable(),
    snapshot: z.record(z.string(), z.unknown()).nullable(),
  })
  .nullable();

export const ExecutionEventsExportSchema = z
  .object({
    filename: z.string(),
    contentType: z.literal('application/json'),
    content: z.string(),
  })
  .nullable();
