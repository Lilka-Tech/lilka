import { z } from 'zod';

export class TriggerResponseDto {
  static TriggerResponse = z.object({
    id: z.uuid(),
    type: z.enum(['file-watch', 'cron', 'webhook']),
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

  static TriggerListResponse = z.array(TriggerResponseDto.TriggerResponse);

  static MutationCreateTriggerResponse = TriggerResponseDto.TriggerResponse;
  static MutationUpdateTriggerResponse = TriggerResponseDto.TriggerResponse.nullable();
  static MutationDeleteTriggerResponse = z.object({ success: z.boolean() });

  static QueryTriggersResponse = TriggerResponseDto.TriggerListResponse;
  static QueryTriggerByIdResponse = TriggerResponseDto.TriggerResponse.nullable();
  static QueryValidateCronResponse = z.object({ valid: z.boolean() });
}

export type TriggerResponse = z.infer<typeof TriggerResponseDto.TriggerResponse>;
