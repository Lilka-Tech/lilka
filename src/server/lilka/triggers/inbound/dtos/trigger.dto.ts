import { z } from 'zod';
import type { TriggerEntity } from '@/server/lilka/triggers/domain/entities/trigger.entity';
import { TriggerType } from '@/server/shared/enums/workflows/trigger-type.enum';

const FilePatternSchema = z
  .string()
  .optional()
  .refine(
    (val) => {
      if (!val) return true;
      try {
        new RegExp(val);
        return true;
      } catch {
        return false;
      }
    },
    { message: 'Invalid regular expression' },
  );

const NullableFilePatternSchema = z
  .string()
  .nullable()
  .optional()
  .refine(
    (val) => {
      if (!val) return true;
      try {
        new RegExp(val);
        return true;
      } catch {
        return false;
      }
    },
    { message: 'Invalid regular expression' },
  );

const TriggerTargetKindSchema = z.enum(['agency', 'agent', 'conversation', 'eval']);
const TriggerEvalActionSchema = z.enum(['run_suite', 'run_regression_suites', 'consolidate_signals']);
const TriggerPackScopeSchema = z.enum(['project', 'user']);
const TriggerEvalOptionsSchema = z.object({
  mode: z.enum(['lightweight', 'sandbox']).optional(),
  modes: z.array(z.enum(['lightweight', 'sandbox'])).optional(),
  autoMatchChangedPath: z.boolean().optional(),
  matchSourceAgency: z.boolean().optional(),
});

const PackAndEvalFields = {
  packSlug: z.string().trim().min(1).nullable().optional(),
  packScope: TriggerPackScopeSchema.nullable().optional(),
  packTriggerSlug: z.string().trim().min(1).nullable().optional(),
  targetKind: TriggerTargetKindSchema.nullable().optional(),
  evalAction: TriggerEvalActionSchema.nullable().optional(),
  evalSuiteSlug: z.string().trim().min(1).nullable().optional(),
  evalOptionsJson: z.string().nullable().optional(),
};

const FileWatchCreateSchema = z.object({
  projectId: z.uuid(),
  type: z.literal(TriggerType.FILE_WATCH),
  name: z.string().trim().min(1).optional(),
  folderPath: z.string().min(1),
  agencyId: z.uuid().optional(),
  isActive: z.boolean().default(true),
  watchForAdditions: z.boolean().default(true),
  watchForModifications: z.boolean().default(false),
  filePattern: FilePatternSchema,
  ...PackAndEvalFields,
});

const CronCreateSchema = z.object({
  projectId: z.uuid(),
  type: z.literal(TriggerType.CRON),
  name: z.string().trim().min(1).optional(),
  cronExpression: z.string().min(1),
  timezone: z.string().optional(),
  agencyId: z.uuid().optional(),
  agentId: z.uuid().optional(),
  conversationId: z.uuid().optional(),
  resumePrompt: z.string().optional(),
  runOnce: z.boolean().default(false),
  scheduledAt: z.iso.datetime().optional(),
  isActive: z.boolean().default(true),
  ...PackAndEvalFields,
});

const EventCreateSchema = z.object({
  projectId: z.uuid(),
  type: z.enum([
    TriggerType.CONVERSATION_END,
    TriggerType.AGENT_RESPONSE_COMPLETE,
    TriggerType.TASK_COMPLETE,
    TriggerType.ERROR_DETECTED,
    TriggerType.RECORDING_COMPLETE,
    TriggerType.EVAL_RUN_FAILED,
  ]),
  name: z.string().trim().min(1).optional(),
  agencyId: z.uuid().optional(),
  agentId: z.uuid().optional(),
  isActive: z.boolean().default(true),
  ...PackAndEvalFields,
});

const IdleCreateSchema = z.object({
  projectId: z.uuid(),
  type: z.literal(TriggerType.IDLE),
  name: z.string().trim().min(1).optional(),
  idleDuration: z
    .string()
    .min(1)
    .regex(/^\d+[mhd]$/, { message: 'Duration must match format like 30m, 2h, or 1d' }),
  agencyId: z.uuid().optional(),
  isActive: z.boolean().default(true),
  runOnce: z.boolean().default(false),
  ...PackAndEvalFields,
});

const AgencyTaskCompleteCreateSchema = z.object({
  projectId: z.uuid(),
  type: z.literal(TriggerType.AGENCY_TASK_COMPLETE),
  name: z.string().trim().min(1).optional(),
  sourceAgencyId: z.uuid().optional(),
  agencyId: z.uuid().optional(),
  isActive: z.boolean().default(true),
  ...PackAndEvalFields,
});

export const CreateTriggerSchema = z.discriminatedUnion('type', [
  FileWatchCreateSchema,
  CronCreateSchema,
  EventCreateSchema,
  IdleCreateSchema,
  AgencyTaskCompleteCreateSchema,
]);

export const UpdateTriggerSchema = z
  .object({
    id: z.uuid(),
    projectId: z.uuid(),
    type: z.enum(TriggerType).optional(),
    name: z.string().trim().min(1).optional(),
    folderPath: z.string().min(1).nullable().optional(),
    agencyId: z.uuid().nullable().optional(),
    agentId: z.uuid().nullable().optional(),
    isActive: z.boolean().optional(),
    watchForAdditions: z.boolean().optional(),
    watchForModifications: z.boolean().optional(),
    filePattern: NullableFilePatternSchema,
    cronExpression: z.string().nullable().optional(),
    timezone: z.string().nullable().optional(),
    conversationId: z.uuid().nullable().optional(),
    resumePrompt: z.string().nullable().optional(),
    runOnce: z.boolean().optional(),
    scheduledAt: z.iso.datetime().nullable().optional(),
    idleDuration: z
      .string()
      .regex(/^\d+[mhd]$/, { message: 'Duration must match format like 30m, 2h, or 1d' })
      .nullable()
      .optional(),
    sourceAgencyId: z.uuid().nullable().optional(),
    ...PackAndEvalFields,
  })
  .superRefine((data, ctx) => {
    if (data.type === TriggerType.CRON && data.cronExpression === undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'cronExpression is required when type is cron',
        path: ['cronExpression'],
      });
    }
    if (data.type === TriggerType.FILE_WATCH && !data.folderPath) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'folderPath is required when type is file-watch',
        path: ['folderPath'],
      });
    }
    if (data.type === TriggerType.IDLE && !data.idleDuration) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'idleDuration is required when type is idle',
        path: ['idleDuration'],
      });
    }
    if (data.type === TriggerType.AGENCY_TASK_COMPLETE && data.targetKind !== 'eval' && !data.sourceAgencyId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'sourceAgencyId is required when type is agency-task-complete',
        path: ['sourceAgencyId'],
      });
    }
  });

export const MutationCreateTriggerInput = CreateTriggerSchema;
export const MutationUpdateTriggerInput = UpdateTriggerSchema;
export const MutationDeleteTriggerInput = z.object({ projectId: z.uuid(), id: z.uuid() });
export const QueryTriggersInput = z.object({ projectId: z.uuid() });
export const QueryTriggerByIdInput = z.object({ projectId: z.uuid(), id: z.uuid() });
export const QueryValidateCronInput = z.object({ expression: z.string() });

export const TriggerResponseSchema = z.object({
  id: z.uuid(),
  projectId: z.uuid(),
  type: z.enum(TriggerType),
  name: z.string().nullable().optional(),
  folderPath: z.string().nullable().optional(),
  agencyId: z.string().nullable().optional(),
  agentId: z.string().nullable().optional(),
  isActive: z.boolean(),
  watchForAdditions: z.boolean(),
  watchForModifications: z.boolean(),
  filePattern: z.string().nullable().optional(),
  cronExpression: z.string().nullable().optional(),
  timezone: z.string().nullable().optional(),
  conversationId: z.string().nullable().optional(),
  resumePrompt: z.string().nullable().optional(),
  runOnce: z.boolean(),
  scheduledAt: z.string().nullable(),
  oneShotClaimedAt: z.string().nullable(),
  scheduler: z
    .object({
      registered: z.boolean(),
      nextFireAt: z.string().nullable(),
      lastAttemptAt: z.string().nullable(),
      lastTaskId: z.string().nullable(),
      lastTaskStatus: z.string().nullable(),
      lastTaskAgencyId: z.string().nullable(),
      lastRunId: z.string().nullable(),
      lastConversationId: z.string().nullable(),
      lastErrorCode: z.string().nullable(),
      historyCoverage: z.literal('durable_attempts_with_legacy_tasks'),
    })
    .optional(),
  idleDuration: z.string().nullable().optional(),
  sourceAgencyId: z.string().nullable().optional(),
  packSlug: z.string().nullable().optional(),
  packScope: TriggerPackScopeSchema.nullable().optional(),
  packTriggerSlug: z.string().nullable().optional(),
  targetKind: TriggerTargetKindSchema.nullable().optional(),
  evalAction: TriggerEvalActionSchema.nullable().optional(),
  evalSuiteSlug: z.string().nullable().optional(),
  evalOptionsJson: z.string().nullable().optional(),
});

export const TriggerPackTriggerSummarySchema = z.object({
  slug: z.string(),
  name: z.string(),
  description: z.string().optional(),
  type: z.enum(TriggerType),
  active: z.boolean(),
  targetKind: TriggerTargetKindSchema,
  evalAction: TriggerEvalActionSchema.nullable().optional(),
  evalSuiteSlug: z.string().nullable().optional(),
  evalOptions: TriggerEvalOptionsSchema.nullable().optional(),
  folderPath: z.string().nullable().optional(),
  filePattern: z.string().nullable().optional(),
  watchForAdditions: z.boolean().optional(),
  watchForModifications: z.boolean().optional(),
  cronExpression: z.string().nullable().optional(),
  timezone: z.string().nullable().optional(),
  idleDuration: z.string().nullable().optional(),
  runOnce: z.boolean().optional(),
  sourceLineRef: z.string().nullable().optional(),
  agencyRef: z.string().nullable().optional(),
  agentRef: z.string().nullable().optional(),
  body: z.string().optional(),
  relativePath: z.string(),
});

export const ScopedTriggerPackSchema = z.object({
  slug: z.string(),
  name: z.string(),
  description: z.string(),
  version: z.string(),
  publisher: z.string().optional(),
  enabled: z.boolean(),
  tags: z.array(z.string()),
  scope: TriggerPackScopeSchema,
  projectId: z.string().nullable(),
  overridesGlobal: z.boolean(),
  overriddenByProject: z.boolean(),
  triggers: z.array(TriggerPackTriggerSummarySchema),
});

export const OfficialTriggerPackSummarySchema = z.object({
  slug: z.string(),
  name: z.string(),
  description: z.string(),
  version: z.string(),
  publisher: z.string(),
  tags: z.array(z.string()),
  publishedAt: z.string(),
  triggers: z.array(
    z.object({
      slug: z.string(),
      name: z.string(),
      description: z.string(),
      type: z.enum(TriggerType),
      targetKind: TriggerTargetKindSchema,
      evalAction: TriggerEvalActionSchema.optional(),
      active: z.boolean(),
    }),
  ),
  installedInUser: z.boolean(),
  installedInProject: z.boolean(),
});

export const ListTriggerPacksInput = z.object({ projectId: z.uuid().nullable().optional() });
export const CreateTriggerPackInput = z.object({
  scope: TriggerPackScopeSchema,
  projectId: z.uuid().nullable().optional(),
  packSlug: z.string().trim().min(1),
  name: z.string().trim().min(1).optional(),
  description: z.string().optional(),
  tags: z.array(z.string()).optional(),
});
export const SavePackTriggerInput = z.object({
  scope: TriggerPackScopeSchema,
  projectId: z.uuid().nullable().optional(),
  packSlug: z.string().trim().min(1),
  triggerSlug: z.string().trim().min(1),
  name: z.string().trim().min(1).optional(),
  description: z.string().optional(),
  type: z.enum(TriggerType),
  active: z.boolean().default(true),
  targetKind: TriggerTargetKindSchema.default('eval'),
  evalAction: TriggerEvalActionSchema.nullable().optional(),
  evalSuiteSlug: z.string().nullable().optional(),
  evalOptions: TriggerEvalOptionsSchema.nullable().optional(),
  folderPath: z.string().nullable().optional(),
  filePattern: z.string().nullable().optional(),
  watchForAdditions: z.boolean().optional(),
  watchForModifications: z.boolean().optional(),
  cronExpression: z.string().nullable().optional(),
  timezone: z.string().nullable().optional(),
  idleDuration: z.string().nullable().optional(),
  runOnce: z.boolean().optional(),
  sourceLineRef: z.string().nullable().optional(),
  agencyRef: z.string().nullable().optional(),
  agentRef: z.string().nullable().optional(),
  body: z.string().optional(),
});
export const TogglePackTriggerInput = z.object({
  scope: TriggerPackScopeSchema,
  projectId: z.uuid().nullable().optional(),
  packSlug: z.string().trim().min(1),
  triggerSlug: z.string().trim().min(1),
  active: z.boolean(),
});
export const DeleteTriggerPackInput = z.object({
  scope: TriggerPackScopeSchema,
  projectId: z.uuid().nullable().optional(),
  packSlug: z.string().trim().min(1),
});
export const InstallOfficialTriggerPackInput = z.object({
  packSlug: z.string().trim().min(1),
  scope: TriggerPackScopeSchema.default('project'),
  projectId: z.uuid().nullable().optional(),
});

export const TriggerListResponseSchema = TriggerResponseSchema.array();
export const DeleteTriggerResponseSchema = z.object({ success: z.boolean() });
export const ValidateCronResponseSchema = z.object({ valid: z.boolean() });

export type CreateTriggerInput = z.infer<typeof CreateTriggerSchema>;
export type UpdateTriggerInput = z.infer<typeof UpdateTriggerSchema>;
export type TriggerResponse = z.infer<typeof TriggerResponseSchema>;

export function toTriggerResponse(entity: TriggerEntity): TriggerResponse {
  if (!entity.projectId) throw new Error('TRIGGER_PROJECT_REQUIRED');
  return {
    id: entity.id,
    projectId: entity.projectId,
    type: entity.type,
    name: entity.name ?? null,
    folderPath: entity.folderPath ?? null,
    agencyId: entity.agencyId ?? null,
    agentId: entity.agentId ?? null,
    isActive: entity.isActive,
    watchForAdditions: entity.watchForAdditions,
    watchForModifications: entity.watchForModifications,
    filePattern: entity.filePattern ?? null,
    cronExpression: entity.cronExpression ?? null,
    timezone: entity.timezone ?? null,
    conversationId: entity.conversationId ?? null,
    resumePrompt: entity.resumePrompt ?? null,
    runOnce: entity.runOnce,
    scheduledAt: entity.scheduledAt ?? null,
    oneShotClaimedAt: entity.oneShotClaimedAt ?? null,
    idleDuration: entity.idleDuration ?? null,
    sourceAgencyId: entity.sourceAgencyId ?? null,
    packSlug: entity.packSlug ?? null,
    packScope: entity.packScope ?? null,
    packTriggerSlug: entity.packTriggerSlug ?? null,
    targetKind: entity.targetKind ?? null,
    evalAction: entity.evalAction ?? null,
    evalSuiteSlug: entity.evalSuiteSlug ?? null,
    evalOptionsJson: entity.evalOptionsJson ?? null,
  };
}

export function toTriggerListResponse(entities: TriggerEntity[]): TriggerResponse[] {
  return entities.map((entity) => toTriggerResponse(entity));
}
