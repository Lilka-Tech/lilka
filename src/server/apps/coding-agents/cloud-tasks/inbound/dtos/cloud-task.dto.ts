import { z } from 'zod';
import { UuidSchema } from '@/server/shared/zod/uuid.schema';

export const CloudTaskStatusSchema = z.enum(['pending', 'running', 'completed', 'failed', 'cancelled']);

export const CloudTaskPayloadSchema = z.object({
  id: UuidSchema,
  tenantId: UuidSchema,
  projectId: UuidSchema,
  agencyId: UuidSchema,
  cloudRunId: UuidSchema,
  status: CloudTaskStatusSchema,
  executionVenue: z.literal('cloud'),
  trigger: z.record(z.string(), z.unknown()),
  output: z.string().nullable(),
  terminalAt: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const CloudTaskCommentPayloadSchema = z.object({
  id: UuidSchema,
  taskId: UuidSchema,
  stepId: UuidSchema.nullable(),
  authorType: z.enum(['agent', 'user', 'system']),
  authorName: z.string().nullable(),
  body: z.string(),
  createdAt: z.string(),
});

export const CloudTaskLiveEventSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('snapshot'),
    agencyId: UuidSchema,
    tasks: z.array(CloudTaskPayloadSchema),
    comments: z.array(CloudTaskCommentPayloadSchema),
  }),
  z.object({
    type: z.enum(['task.created', 'task.status', 'task.comment', 'task.completed', 'task.failed']),
    agencyId: UuidSchema,
    task: CloudTaskPayloadSchema,
    comment: CloudTaskCommentPayloadSchema.optional(),
  }),
]);

export const SubscriptionAgencyCloudTasksInput = z.object({
  agencyId: UuidSchema,
});

export const QueryCloudTasksByAgencyInput = z.object({
  agencyId: UuidSchema,
});

export const QueryCloudTaskCommentsInput = z.object({
  taskId: UuidSchema,
});

export const CloudTaskListResponseSchema = z.array(CloudTaskPayloadSchema);
export const CloudTaskCommentListResponseSchema = z.array(CloudTaskCommentPayloadSchema);

export type SubscriptionAgencyCloudTasksInput = z.infer<typeof SubscriptionAgencyCloudTasksInput>;
