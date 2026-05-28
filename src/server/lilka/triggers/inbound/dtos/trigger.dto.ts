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

const WebhookSlugSchema = z
  .string()
  .min(3)
  .max(80)
  .regex(/^[a-z0-9][a-z0-9-_]*$/u, 'Use lowercase letters, numbers, hyphens or underscores')
  .optional();

const FileWatchCreateSchema = z.object({
  type: z.literal(TriggerType.FILE_WATCH),
  name: z.string().min(1).optional(),
  folderPath: z.string().min(1),
  agencyId: z.uuid(),
  isActive: z.boolean().default(true),
  watchForAdditions: z.boolean().default(true),
  watchForModifications: z.boolean().default(false),
  filePattern: FilePatternSchema,
});

const CronCreateSchema = z.object({
  type: z.literal(TriggerType.CRON),
  name: z.string().min(1).optional(),
  cronExpression: z.string().min(1),
  timezone: z.string().optional(),
  agencyId: z.uuid(),
  isActive: z.boolean().default(true),
});

const WebhookCreateSchema = z.object({
  type: z.literal(TriggerType.WEBHOOK),
  name: z.string().min(1).optional(),
  webhookSlug: WebhookSlugSchema,
  webhookSecret: z.string().min(1).optional(),
  agencyId: z.uuid(),
  isActive: z.boolean().default(true),
});

export const CreateTriggerSchema = z.discriminatedUnion('type', [FileWatchCreateSchema, CronCreateSchema, WebhookCreateSchema]);

export const UpdateTriggerSchema = z
  .object({
    id: z.uuid(),
    type: z.nativeEnum(TriggerType).optional(),
    name: z.string().min(1).nullable().optional(),
    folderPath: z.string().min(1).nullable().optional(),
    agencyId: z.uuid().optional(),
    isActive: z.boolean().optional(),
    watchForAdditions: z.boolean().optional(),
    watchForModifications: z.boolean().optional(),
    filePattern: NullableFilePatternSchema,
    cronExpression: z.string().nullable().optional(),
    timezone: z.string().nullable().optional(),
    webhookSlug: WebhookSlugSchema.nullable().optional(),
    webhookSecret: z.string().min(1).nullable().optional(),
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
  });

export const MutationCreateTriggerInput = CreateTriggerSchema;
export const MutationUpdateTriggerInput = UpdateTriggerSchema;
export const MutationDeleteTriggerInput = z.object({ id: z.uuid() });
export const QueryTriggerByIdInput = z.object({ id: z.uuid() });
export const QueryValidateCronInput = z.object({ expression: z.string() });

export const TriggerResponseSchema = z.object({
  id: z.uuid(),
  type: z.nativeEnum(TriggerType),
  name: z.string().nullable().optional(),
  folderPath: z.string().nullable().optional(),
  agencyId: z.string(),
  isActive: z.boolean(),
  watchForAdditions: z.boolean(),
  watchForModifications: z.boolean(),
  filePattern: z.string().nullable().optional(),
  cronExpression: z.string().nullable().optional(),
  timezone: z.string().nullable().optional(),
  webhookSlug: z.string().nullable().optional(),
  webhookSecret: z.string().nullable().optional(),
  webhookPath: z.string().nullable().optional(),
});

export const TriggerListResponseSchema = TriggerResponseSchema.array();
export const DeleteTriggerResponseSchema = z.object({ success: z.boolean() });
export const ValidateCronResponseSchema = z.object({ valid: z.boolean() });

export type CreateTriggerInput = z.infer<typeof CreateTriggerSchema>;
export type UpdateTriggerInput = z.infer<typeof UpdateTriggerSchema>;
export type TriggerResponse = z.infer<typeof TriggerResponseSchema>;

export function toTriggerResponse(entity: TriggerEntity): TriggerResponse {
  return {
    id: entity.id,
    type: entity.type,
    name: entity.name ?? null,
    folderPath: entity.folderPath ?? null,
    agencyId: entity.agencyId,
    isActive: entity.isActive,
    watchForAdditions: entity.watchForAdditions,
    watchForModifications: entity.watchForModifications,
    filePattern: entity.filePattern ?? null,
    cronExpression: entity.cronExpression ?? null,
    timezone: entity.timezone ?? null,
    webhookSlug: entity.webhookSlug ?? null,
    webhookSecret: entity.webhookSecret ?? null,
    webhookPath: entity.webhookSlug ? `/webhook/triggers/${entity.webhookSlug}` : null,
  };
}

export function toTriggerListResponse(entities: TriggerEntity[]): TriggerResponse[] {
  return entities.map((entity) => toTriggerResponse(entity));
}
