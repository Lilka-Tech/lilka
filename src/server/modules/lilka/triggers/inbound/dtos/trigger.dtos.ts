import { z } from 'zod';

const FileWatchCreateSchema = z.object({
  type: z.literal('file-watch'),
  folderPath: z.string().min(1),
  agencyId: z.uuid(),
  isActive: z.boolean().default(true),
  watchForAdditions: z.boolean().default(true),
  watchForModifications: z.boolean().default(false),
  filePattern: z.string().optional().refine(
    (val) => { if (!val) return true; try { new RegExp(val); return true; } catch { return false; } },
    { message: 'Invalid regular expression' },
  ),
});

const CronCreateSchema = z.object({
  type: z.literal('cron'),
  cronExpression: z.string().min(1),
  timezone: z.string().optional(),
  agencyId: z.uuid(),
  isActive: z.boolean().default(true),
});

export const CreateTriggerSchema = z.discriminatedUnion('type', [
  FileWatchCreateSchema,
  CronCreateSchema,
]);

export const UpdateTriggerSchema = z.object({
  id: z.uuid(),
  type: z.enum(['file-watch', 'cron']).optional(),
  folderPath: z.string().min(1).optional(),
  agencyId: z.uuid().optional(),
  isActive: z.boolean().optional(),
  watchForAdditions: z.boolean().optional(),
  watchForModifications: z.boolean().optional(),
  filePattern: z.string().nullable().optional().refine(
    (val) => { if (!val) return true; try { new RegExp(val); return true; } catch { return false; } },
    { message: 'Invalid regular expression' },
  ),
  cronExpression: z.string().nullable().optional(),
  timezone: z.string().nullable().optional(),
}).superRefine((data, ctx) => {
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

export type CreateTriggerInput = z.infer<typeof CreateTriggerSchema>;
export type UpdateTriggerInput = z.infer<typeof UpdateTriggerSchema>;

export const TriggerSchema = z.object({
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

export type TriggerDto = z.infer<typeof TriggerSchema>;

export const MutationCreateTriggerInput = CreateTriggerSchema;
export const MutationCreateTriggerOutput = TriggerSchema;

export const MutationUpdateTriggerInput = UpdateTriggerSchema;
export const MutationUpdateTriggerOutput = TriggerSchema;

export const MutationDeleteTriggerInput = z.string();
export const MutationDeleteTriggerOutput = z.object({ success: z.boolean() });

export const QueryTriggersOutput = z.array(TriggerSchema);

export const QueryTriggerByIdInput = z.string();
export const QueryTriggerByIdOutput = TriggerSchema;

export const QueryValidateCronInput = z.string();
export const QueryValidateCronOutput = z.object({ valid: z.boolean() });
