import { z } from 'zod';

export class TriggerDtoHelper {
  static FileWatchCreateSchema = z.object({
    type: z.literal('file-watch'),
    folderPath: z.string().min(1),
    agencyId: z.uuid(),
    isActive: z.boolean().default(true),
    watchForAdditions: z.boolean().default(true),
    watchForModifications: z.boolean().default(false),
    filePattern: z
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
      ),
  });

  static CronCreateSchema = z.object({
    type: z.literal('cron'),
    cronExpression: z.string().min(1),
    timezone: z.string().optional(),
    agencyId: z.uuid(),
    isActive: z.boolean().default(true),
  });

  static CreateTriggerSchema = z.discriminatedUnion('type', [TriggerDtoHelper.FileWatchCreateSchema, TriggerDtoHelper.CronCreateSchema]);

  static UpdateTriggerSchema = z
    .object({
      id: z.uuid(),
      type: z.enum(['file-watch', 'cron']).optional(),
      folderPath: z.string().min(1).optional(),
      agencyId: z.uuid().optional(),
      isActive: z.boolean().optional(),
      watchForAdditions: z.boolean().optional(),
      watchForModifications: z.boolean().optional(),
      filePattern: z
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
        ),
      cronExpression: z.string().nullable().optional(),
      timezone: z.string().nullable().optional(),
    })
    .superRefine((data, ctx) => {
      if (data.type === 'cron' && data.cronExpression === undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'cronExpression is required when type is cron',
          path: ['cronExpression'],
        });
      }
      if (data.type === 'file-watch' && data.folderPath === undefined) {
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

export type CreateTriggerInput = z.infer<typeof TriggerDtoHelper.CreateTriggerSchema>;
export type UpdateTriggerInput = z.infer<typeof TriggerDtoHelper.UpdateTriggerSchema>;

export const TriggerCreateDataSchema = z.object({
  type: z.enum(['file-watch', 'cron']),
  folderPath: z.string().optional(),
  agencyId: z.string(),
  isActive: z.boolean(),
  watchForAdditions: z.boolean().optional(),
  watchForModifications: z.boolean().optional(),
  filePattern: z.string().optional(),
  cronExpression: z.string().optional(),
  timezone: z.string().optional(),
});
export type TriggerCreateData = z.infer<typeof TriggerCreateDataSchema>;

export const TriggerUpdateDataSchema = z.object({
  id: z.string(),
  type: z.enum(['file-watch', 'cron']).optional(),
  folderPath: z.string().optional(),
  agencyId: z.string().optional(),
  isActive: z.boolean().optional(),
  watchForAdditions: z.boolean().optional(),
  watchForModifications: z.boolean().optional(),
  filePattern: z.string().nullable().optional(),
  cronExpression: z.string().nullable().optional(),
  timezone: z.string().nullable().optional(),
});
export type TriggerUpdateData = z.infer<typeof TriggerUpdateDataSchema>;
