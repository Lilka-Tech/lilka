/**
 * External tRPC client contract for the standalone coding-agents service.
 * Kept self-contained so the Lilka desktop app compiles independently of the
 * coding-agents repository.
 */

import { initTRPC } from '@trpc/server';
import { z } from 'zod';
import { UuidSchema } from '@/server/shared/zod/uuid.schema';

const t = initTRPC.create();
const publicProcedure = t.procedure;

const ProjectFileInputSchema = z.object({
  path: z.string().min(1).max(1024),
  contentBase64: z.string(),
});
const PublishProjectFilesInputSchema = z.object({
  projectId: z.string().min(1),
  files: ProjectFileInputSchema.array().min(1),
});
const PullProjectFilesInputSchema = z.object({ projectId: z.string().min(1) });
const PushProjectFileInputSchema = z.object({
  projectId: z.string().min(1),
  file: ProjectFileInputSchema,
  baseVersion: z.number().int().min(0),
});
const DeleteProjectFilesInputSchema = z.object({ projectId: z.string().min(1) });
const ProjectFileManifestEntrySchema = z.object({
  path: z.string(),
  checksum: z.string(),
  size: z.number(),
  version: z.number(),
  state: z.enum(['active', 'read_only', 'archived']),
});
const PublishProjectFilesOutputSchema = z.object({ files: ProjectFileManifestEntrySchema.array() });
const PullProjectFilesOutputSchema = z.object({ files: ProjectFileManifestEntrySchema.array() });
const PushProjectFileOutputSchema = z.object({ status: z.enum(['ok', 'conflict']), version: z.number() });
const DeleteProjectFilesOutputSchema = z.object({ deleted: z.number() });

const id = z.uuid();
const digest = z.string().regex(/^sha256:[a-f0-9]{64}$/);
const identifier = z.string().regex(/^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/);
const CloudAppFilePathSchema = z
  .string()
  .max(512)
  .refine((value) => value.split('/').every((segment) => segment !== '.' && segment !== '..' && /^[a-zA-Z0-9_.-]+$/.test(segment)));
const CloudAppFileSchema = z.strictObject({ path: CloudAppFilePathSchema, checksum: digest });
const agencySchema = z.strictObject({ name: identifier, deploymentRevisionId: id });
const configKey = identifier.refine((key) => !/(secret|token|password|credential|api[_-]?key)/i.test(key));
const configValue = z.union([z.string().max(2048), z.number(), z.boolean()]);
const moduleSchema = z.strictObject({ name: identifier, versionId: id, configuration: z.record(configKey, configValue).default({}) });
const CloudModulePublishSchema = z.strictObject({
  projectId: id,
  name: identifier,
  files: z.array(CloudAppFileSchema).min(1).max(100),
  parameters: z.record(configKey, z.enum(['string', 'number', 'boolean'])),
});
const secretSchema = z.strictObject({ name: z.string().regex(/^[A-Z][A-Z0-9_]{1,127}$/), secretId: id });
const CloudAppRevisionInputSchema = z.strictObject({
  appId: id,
  files: z.array(CloudAppFileSchema).min(1).max(1000),
  agencies: z.array(agencySchema).min(1).max(100),
  modules: z.array(moduleSchema).max(100),
  secrets: z.array(secretSchema).max(100),
});

const CloudTaskStatusSchema = z.enum(['pending', 'running', 'completed', 'failed', 'cancelled']);
const CloudTaskPayloadSchema = z.object({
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
const CloudTaskCommentPayloadSchema = z.object({
  id: UuidSchema,
  taskId: UuidSchema,
  stepId: UuidSchema.nullable(),
  authorType: z.enum(['agent', 'user', 'system']),
  authorName: z.string().nullable(),
  body: z.string(),
  createdAt: z.string(),
});
const CloudTaskLiveEventSchema = z.discriminatedUnion('type', [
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
const SubscriptionAgencyCloudTasksInput = z.object({ agencyId: UuidSchema });
const QueryCloudTasksByAgencyInput = z.object({ agencyId: UuidSchema });
const QueryCloudTaskCommentsInput = z.object({ taskId: UuidSchema });
const CloudTaskListResponseSchema = z.array(CloudTaskPayloadSchema);
const CloudTaskCommentListResponseSchema = z.array(CloudTaskCommentPayloadSchema);

const appRouter = t.router({
  cloudProjectFilesRouter: t.router({
    publish: publicProcedure
      .input(PublishProjectFilesInputSchema)
      .output(PublishProjectFilesOutputSchema)
      .mutation(async () => 'PLACEHOLDER_DO_NOT_REMOVE' as any),
    pull: publicProcedure
      .input(PullProjectFilesInputSchema)
      .output(PullProjectFilesOutputSchema)
      .query(async () => 'PLACEHOLDER_DO_NOT_REMOVE' as any),
    push: publicProcedure
      .input(PushProjectFileInputSchema)
      .output(PushProjectFileOutputSchema)
      .mutation(async () => 'PLACEHOLDER_DO_NOT_REMOVE' as any),
    delete: publicProcedure
      .input(DeleteProjectFilesInputSchema)
      .output(DeleteProjectFilesOutputSchema)
      .mutation(async () => 'PLACEHOLDER_DO_NOT_REMOVE' as any),
  }),
  cloudApps: t.router({
    create: publicProcedure
      .input(z.strictObject({ projectId: z.uuid(), name: z.string().trim().min(1).max(100) }))
      .output(z.object({ id: z.uuid() }))
      .mutation(async () => 'PLACEHOLDER_DO_NOT_REMOVE' as any),
    publish: publicProcedure
      .input(CloudAppRevisionInputSchema)
      .output(z.object({ id: z.uuid(), appId: z.uuid(), digest: z.string() }))
      .mutation(async () => 'PLACEHOLDER_DO_NOT_REMOVE' as any),
    setApprovalPolicy: publicProcedure
      .input(z.strictObject({ appId: z.uuid(), approverIds: z.array(z.uuid()).max(100) }))
      .output(z.object({ success: z.literal(true) }))
      .mutation(async () => 'PLACEHOLDER_DO_NOT_REMOVE' as any),
    approve: publicProcedure
      .input(z.strictObject({ appId: z.uuid(), revisionId: z.uuid() }))
      .output(z.object({ success: z.literal(true) }))
      .mutation(async () => 'PLACEHOLDER_DO_NOT_REMOVE' as any),
    activate: publicProcedure
      .input(z.strictObject({ appId: z.uuid(), revisionId: z.uuid() }))
      .output(z.object({ success: z.literal(true) }))
      .mutation(async () => 'PLACEHOLDER_DO_NOT_REMOVE' as any),
    run: publicProcedure
      .input(
        z.strictObject({ appId: z.uuid(), revisionId: z.uuid() }).extend({
          agencyName: z.string().regex(/^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/),
          idempotencyKey: z.string().trim().min(1).max(128),
          payload: z.json(),
        }),
      )
      .output(z.object({ runId: z.uuid() }))
      .mutation(async () => 'PLACEHOLDER_DO_NOT_REMOVE' as any),
    runStatus: publicProcedure
      .input(z.strictObject({ appId: z.uuid(), runId: z.uuid() }))
      .output(z.object({ runId: z.uuid(), revisionId: z.uuid(), status: z.string(), outcome: z.json().nullable() }))
      .query(async () => 'PLACEHOLDER_DO_NOT_REMOVE' as any),
    audit: publicProcedure
      .input(z.strictObject({ appId: z.uuid(), revisionId: z.uuid().optional(), limit: z.number().int().min(1).max(200).default(100) }))
      .output(
        z.array(
          z.object({
            id: z.uuid(),
            revisionId: z.uuid().nullable(),
            runId: z.uuid().nullable(),
            actorId: z.string().nullable(),
            action: z.string(),
            occurredAt: z.iso.datetime(),
          }),
        ),
      )
      .query(async () => 'PLACEHOLDER_DO_NOT_REMOVE' as any),
    usage: publicProcedure
      .input(z.strictObject({ appId: z.uuid(), from: z.iso.datetime({ offset: true }), to: z.iso.datetime({ offset: true }) }))
      .output(z.object({ inputTokens: z.string(), outputTokens: z.string() }))
      .query(async () => 'PLACEHOLDER_DO_NOT_REMOVE' as any),
    revision: publicProcedure
      .input(z.strictObject({ appId: z.uuid(), revisionId: z.uuid().optional(), path: CloudAppFilePathSchema.optional() }))
      .output(
        z.object({
          id: z.uuid(),
          digest: z.string(),
          active: z.boolean(),
          contents: z.string().nullable(),
          files: z.array(z.object({ path: z.string(), checksum: z.string(), size: z.number() })),
          agencies: z.array(z.string()),
          modules: z.array(z.string()),
        }),
      )
      .query(async () => 'PLACEHOLDER_DO_NOT_REMOVE' as any),
    publishModule: publicProcedure
      .input(CloudModulePublishSchema)
      .output(z.object({ id: z.uuid(), digest: z.string() }))
      .mutation(async () => 'PLACEHOLDER_DO_NOT_REMOVE' as any),
    shareModule: publicProcedure
      .input(z.strictObject({ versionId: z.uuid(), recipientTenantId: z.uuid() }))
      .output(z.object({ success: z.literal(true) }))
      .mutation(async () => 'PLACEHOLDER_DO_NOT_REMOVE' as any),
    module: publicProcedure
      .input(
        z.strictObject({ appId: z.uuid(), revisionId: z.uuid() }).extend({
          name: z.string().min(1).max(64),
          path: CloudAppFilePathSchema.optional(),
        }),
      )
      .output(
        z.object({
          versionId: z.uuid(),
          digest: z.string(),
          configuration: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])),
          files: z.array(z.object({ path: z.string(), checksum: z.string(), size: z.number() })),
          contents: z.string().nullable(),
        }),
      )
      .query(async () => 'PLACEHOLDER_DO_NOT_REMOVE' as any),
  }),
  cloudTasks: t.router({
    listByAgency: publicProcedure
      .input(QueryCloudTasksByAgencyInput)
      .output(CloudTaskListResponseSchema)
      .query(async () => 'PLACEHOLDER_DO_NOT_REMOVE' as any),
    listTaskComments: publicProcedure
      .input(QueryCloudTaskCommentsInput)
      .output(CloudTaskCommentListResponseSchema)
      .query(async () => 'PLACEHOLDER_DO_NOT_REMOVE' as any),
    subscribeAgencyCloudTasks: publicProcedure
      .input(SubscriptionAgencyCloudTasksInput)
      .output(CloudTaskLiveEventSchema)
      .subscription(async () => 'PLACEHOLDER_DO_NOT_REMOVE' as any),
  }),
});

export type AppRouter = typeof appRouter;
