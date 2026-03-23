import { z } from 'zod';

export const CreateAgencySchema = z.object({
  name: z.string().min(1),
  description: z.string().min(1),
  outputPath: z.string().min(1),
  parentAgencyId: z.string().optional(),
  triggerFolder: z.string().optional(),
  enableDirectChat: z.boolean().optional().default(false),
});

export const UpdateAgencySchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1).optional(),
  description: z.string().min(1).optional(),
  outputPath: z.string().min(1).optional(),
  parentAgencyId: z.string().optional().nullable(),
  triggerFolder: z.string().optional().nullable(),
  enableDirectChat: z.boolean().optional(),
});

export const ExecuteAgencySchema = z.object({
  agencyId: z.uuid(),
  input: z.string().min(1),
});

export type CreateAgencyInput = z.infer<typeof CreateAgencySchema>;
export type UpdateAgencyInput = z.infer<typeof UpdateAgencySchema>;
export type ExecuteAgencyInput = z.infer<typeof ExecuteAgencySchema>;

const AgencyRefSchema = z.object({ id: z.string(), name: z.string() });

export const AgencySchema = CreateAgencySchema.extend({
  id: z.uuid(),
  steps: z
    .array(z.object({ id: z.string(), name: z.string(), description: z.string() }))
    .optional(),
  parentAgency: AgencyRefSchema.nullable().optional(),
  childAgencies: z.array(AgencyRefSchema).optional(),
});

export type AgencyDto = z.infer<typeof AgencySchema>;

export const MutationCreateAgencyInput = CreateAgencySchema;
export const MutationCreateAgencyOutput = AgencySchema;

export const MutationUpdateAgencyInput = UpdateAgencySchema;
export const MutationUpdateAgencyOutput = AgencySchema;

export const MutationDeleteAgencyInput = z.string();
export const MutationDeleteAgencyOutput = AgencySchema;

export const QueryAgenciesOutput = z.array(AgencySchema);

export const QueryAgencyByIdInput = z.string();
export const QueryAgencyByIdOutput = AgencySchema;

export const MutationExecuteAgencyInput = ExecuteAgencySchema;
