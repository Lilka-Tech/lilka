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
  filePattern: z.string().optional(),
});

export type CreateTriggerInput = z.infer<typeof CreateTriggerSchema>;
export type UpdateTriggerInput = z.infer<typeof UpdateTriggerSchema>;

export const TriggerSchema = CreateTriggerSchema.extend({
  id: z.uuid(),
  createdAt: z.date(),
}).loose();

export type TriggerDto = z.infer<typeof TriggerSchema>;

export const MutationCreateTrigger = {
  input: CreateTriggerSchema,
  output: TriggerSchema,
};

export const MutationUpdateTrigger = {
  input: UpdateTriggerSchema,
  output: TriggerSchema,
};

export const MutationDeleteTrigger = {
  input: z.string(),
  output: TriggerSchema,
};

export const QueryTriggers = {
  output: TriggerSchema,
};

export const QueryTriggerById = {
  input: z.string(),
  output: TriggerSchema,
};
