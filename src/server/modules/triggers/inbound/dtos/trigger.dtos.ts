import { z } from 'zod';

export const CreateTriggerSchema = z.object({
  folderPath: z.string().min(1),
  agencyId: z.uuid(),
  isActive: z.boolean().default(true),
  watchForAdditions: z.boolean().default(true),
  watchForModifications: z.boolean().default(false),
  filePattern: z.string().optional(),
});

export const UpdateTriggerSchema = z.object({
  id: z.uuid(),
  folderPath: z.string().min(1).optional(),
  agencyId: z.uuid().optional(),
  isActive: z.boolean().optional(),
  watchForAdditions: z.boolean().optional(),
  watchForModifications: z.boolean().optional(),
  filePattern: z.string().nullable().optional(),
});

export type CreateTriggerInput = z.infer<typeof CreateTriggerSchema>;
export type UpdateTriggerInput = z.infer<typeof UpdateTriggerSchema>;

export const TriggerSchema = z
  .object({
    id: z.uuid(),
    folderPath: z.string(),
    agencyId: z.string(),
    isActive: z.boolean(),
    watchForAdditions: z.boolean(),
    watchForModifications: z.boolean(),
    filePattern: z.string().nullable().optional(),
  })
  .passthrough();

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
