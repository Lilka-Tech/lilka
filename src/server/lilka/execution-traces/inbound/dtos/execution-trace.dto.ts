import { z } from 'zod';

export const QueryExecutionTraceInputSchema = z.object({
  projectId: z.uuid(),
  traceId: z.uuid(),
});

const ExecutionTraceSchema = z.object({
  id: z.string(),
  projectId: z.string(),
  conversationId: z.string().nullable().optional(),
  agencyId: z.string().nullable().optional(),
  taskId: z.string().nullable().optional(),
  taskStepId: z.string().nullable().optional(),
  attempt: z.number().nullable().optional(),
  workspaceLineageId: z.string().nullable().optional(),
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
  createdAt: z.coerce.date(),
});

const ContextSnapshotSchema = z.object({
  id: z.string(),
  traceId: z.string(),
  taskId: z.string().nullable().optional(),
  stepId: z.string().nullable().optional(),
  spanId: z.string().nullable().optional(),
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
  failure: z.record(z.string(), z.unknown()).nullable().optional(),
  createdAt: z.coerce.date(),
});

export const ExecutionTraceDetailResponseSchema = z
  .object({
    trace: ExecutionTraceSchema,
    events: z.array(TraceEventSchema),
    snapshots: z.array(ContextSnapshotSchema),
    checkpoints: z.array(ContextCheckpointSchema),
  })
  .nullable();
