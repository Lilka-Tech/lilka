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

  static CreateTriggerSchema = z.discriminatedUnion('type', [
    TriggerDtoHelper.FileWatchCreateSchema,
    TriggerDtoHelper.CronCreateSchema,
  ]);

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

  static TriggerSchema = z.object({
    id: z.uuid(),
    type: z.enum(['file-watch', 'cron']),
    folderPath: z.string().nullable().optional(),
    agencyId: z.string(),
    isActive: z.boolean(),
    watchForAdditions: z.boolean(),
    watchForModifications: z.boolean(),
    filePattern: z.string().nullable().optional(),
    cronExpression: z.string().nullable().optional(),
    timezone: z.string().nullable().optional(),
  });

  static MutationCreateTriggerInput = TriggerDtoHelper.CreateTriggerSchema;
  static MutationCreateTriggerOutput = TriggerDtoHelper.TriggerSchema;

  static MutationUpdateTriggerInput = TriggerDtoHelper.UpdateTriggerSchema;
  static MutationUpdateTriggerOutput = TriggerDtoHelper.TriggerSchema;

  static MutationDeleteTriggerInput = z.string();
  static MutationDeleteTriggerOutput = z.object({ success: z.boolean() });

  static QueryTriggersOutput = z.array(TriggerDtoHelper.TriggerSchema);

  static QueryTriggerByIdInput = z.string();
  static QueryTriggerByIdOutput = TriggerDtoHelper.TriggerSchema;

  static QueryValidateCronInput = z.string();
  static QueryValidateCronOutput = z.object({ valid: z.boolean() });
}

export const CreateTriggerSchema = TriggerDtoHelper.CreateTriggerSchema;
export const UpdateTriggerSchema = TriggerDtoHelper.UpdateTriggerSchema;
export const TriggerSchema = TriggerDtoHelper.TriggerSchema;

export const MutationCreateTriggerInput = TriggerDtoHelper.MutationCreateTriggerInput;
export const MutationCreateTriggerOutput = TriggerDtoHelper.MutationCreateTriggerOutput;
export const MutationUpdateTriggerInput = TriggerDtoHelper.MutationUpdateTriggerInput;
export const MutationUpdateTriggerOutput = TriggerDtoHelper.MutationUpdateTriggerOutput;
export const MutationDeleteTriggerInput = TriggerDtoHelper.MutationDeleteTriggerInput;
export const MutationDeleteTriggerOutput = TriggerDtoHelper.MutationDeleteTriggerOutput;
export const QueryTriggersOutput = TriggerDtoHelper.QueryTriggersOutput;
export const QueryTriggerByIdInput = TriggerDtoHelper.QueryTriggerByIdInput;
export const QueryTriggerByIdOutput = TriggerDtoHelper.QueryTriggerByIdOutput;
export const QueryValidateCronInput = TriggerDtoHelper.QueryValidateCronInput;
export const QueryValidateCronOutput = TriggerDtoHelper.QueryValidateCronOutput;

export type CreateTriggerInput = z.infer<typeof TriggerDtoHelper.CreateTriggerSchema>;
export type UpdateTriggerInput = z.infer<typeof TriggerDtoHelper.UpdateTriggerSchema>;
export type TriggerDto = z.infer<typeof TriggerDtoHelper.TriggerSchema>;


// tRPC re-exports: expose Helper members as top-level consts
export const CronCreateSchema = TriggerDtoHelper.CronCreateSchema;
export const FileWatchCreateSchema = TriggerDtoHelper.FileWatchCreateSchema;
