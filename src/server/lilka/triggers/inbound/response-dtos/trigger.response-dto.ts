import { z } from 'zod';

export class TriggerResponseDto {
  static TriggerResponse = z.object({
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

  static TriggerListResponse = z.array(TriggerResponseDto.TriggerResponse);

  static MutationCreateTriggerResponse = TriggerResponseDto.TriggerResponse;
  static MutationUpdateTriggerResponse = TriggerResponseDto.TriggerResponse;
  static MutationDeleteTriggerResponse = z.object({ success: z.boolean() });

  static QueryTriggersResponse = TriggerResponseDto.TriggerListResponse;
  static QueryTriggerByIdResponse = TriggerResponseDto.TriggerResponse;
  static QueryValidateCronResponse = z.object({ valid: z.boolean() });
}
