import { z } from 'zod';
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

export class TriggerDtoHelper {
  static FileWatchCreateSchema = z.object({
    type: z.literal(TriggerType.FILE_WATCH),
    name: z.string().min(1).optional(),
    folderPath: z.string().min(1),
    agencyId: z.uuid(),
    isActive: z.boolean().default(true),
    watchForAdditions: z.boolean().default(true),
    watchForModifications: z.boolean().default(false),
    filePattern: FilePatternSchema,
  });

  static CronCreateSchema = z.object({
    type: z.literal(TriggerType.CRON),
    name: z.string().min(1).optional(),
    cronExpression: z.string().min(1),
    timezone: z.string().optional(),
    agencyId: z.uuid(),
    isActive: z.boolean().default(true),
  });

  static WebhookCreateSchema = z.object({
    type: z.literal(TriggerType.WEBHOOK),
    name: z.string().min(1).optional(),
    webhookSlug: WebhookSlugSchema,
    webhookSecret: z.string().min(1).optional(),
    agencyId: z.uuid(),
    isActive: z.boolean().default(true),
  });

  static CreateTriggerSchema = z.discriminatedUnion('type', [
    TriggerDtoHelper.FileWatchCreateSchema,
    TriggerDtoHelper.CronCreateSchema,
    TriggerDtoHelper.WebhookCreateSchema,
  ]);

  static UpdateTriggerSchema = z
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

  static MutationCreateTriggerInput = TriggerDtoHelper.CreateTriggerSchema;
  static MutationUpdateTriggerInput = TriggerDtoHelper.UpdateTriggerSchema;
  static MutationDeleteTriggerInput = z.object({ id: z.uuid() });
  static QueryTriggerByIdInput = z.object({ id: z.uuid() });
  static QueryValidateCronInput = z.object({ expression: z.string() });
}

export const CreateTriggerSchema = TriggerDtoHelper.CreateTriggerSchema;
export const UpdateTriggerSchema = TriggerDtoHelper.UpdateTriggerSchema;

export const MutationCreateTriggerInput = TriggerDtoHelper.MutationCreateTriggerInput;
export const MutationUpdateTriggerInput = TriggerDtoHelper.MutationUpdateTriggerInput;
export const MutationDeleteTriggerInput = TriggerDtoHelper.MutationDeleteTriggerInput;
export const QueryTriggerByIdInput = TriggerDtoHelper.QueryTriggerByIdInput;
export const QueryValidateCronInput = TriggerDtoHelper.QueryValidateCronInput;

export const CronCreateSchema = TriggerDtoHelper.CronCreateSchema;
export const FileWatchCreateSchema = TriggerDtoHelper.FileWatchCreateSchema;
export const WebhookCreateSchema = TriggerDtoHelper.WebhookCreateSchema;

export type CreateTriggerInput = z.infer<typeof TriggerDtoHelper.CreateTriggerSchema>;
export type UpdateTriggerInput = z.infer<typeof TriggerDtoHelper.UpdateTriggerSchema>;

export const TriggerCreateDataSchema = z.object({
  type: z.nativeEnum(TriggerType),
  name: z.string().optional(),
  folderPath: z.string().optional(),
  agencyId: z.string(),
  isActive: z.boolean(),
  watchForAdditions: z.boolean().optional(),
  watchForModifications: z.boolean().optional(),
  filePattern: z.string().optional(),
  cronExpression: z.string().optional(),
  timezone: z.string().optional(),
  webhookSlug: z.string().optional(),
  webhookSecret: z.string().optional(),
});
export type TriggerCreateData = z.infer<typeof TriggerCreateDataSchema>;

export const TriggerUpdateDataSchema = z.object({
  id: z.string(),
  type: z.nativeEnum(TriggerType).optional(),
  name: z.string().nullable().optional(),
  folderPath: z.string().nullable().optional(),
  agencyId: z.string().optional(),
  isActive: z.boolean().optional(),
  watchForAdditions: z.boolean().optional(),
  watchForModifications: z.boolean().optional(),
  filePattern: z.string().nullable().optional(),
  cronExpression: z.string().nullable().optional(),
  timezone: z.string().nullable().optional(),
  webhookSlug: z.string().nullable().optional(),
  webhookSecret: z.string().nullable().optional(),
});
export type TriggerUpdateData = z.infer<typeof TriggerUpdateDataSchema>;
