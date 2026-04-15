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

  static MutationCreateTriggerInput = TriggerDtoHelper.CreateTriggerSchema;
  static MutationUpdateTriggerInput = TriggerDtoHelper.UpdateTriggerSchema;
  static MutationDeleteTriggerInput = z.string();
  static QueryTriggerByIdInput = z.string();
  static QueryValidateCronInput = z.string();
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

// Backward-compat re-exports — canonical definitions now in inbound/response-dtos/
import { TriggerResponseDto } from '../../inbound/response-dtos/trigger.response-dto';
export const TriggerSchema = TriggerResponseDto.TriggerResponse;
export const QueryTriggersOutput = TriggerResponseDto.QueryTriggersResponse;
export const QueryTriggerByIdOutput = TriggerResponseDto.QueryTriggerByIdResponse;
export const QueryValidateCronOutput = TriggerResponseDto.QueryValidateCronResponse;
export const MutationCreateTriggerOutput = TriggerResponseDto.MutationCreateTriggerResponse;
export const MutationUpdateTriggerOutput = TriggerResponseDto.MutationUpdateTriggerResponse;
export const MutationDeleteTriggerOutput = TriggerResponseDto.MutationDeleteTriggerResponse;
export type TriggerDto = z.infer<typeof TriggerResponseDto.TriggerResponse>;
