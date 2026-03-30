import { z } from 'zod';

export const OutputFormatEnum = z.enum(['md', 'txt', 'json']);

export const CreateAgencySchema = z.object({
  name: z.string().min(1),
  description: z.string().min(1),
  outputPath: z.string().min(1).optional(),
  outputFormat: OutputFormatEnum.optional().default('md'),
  parentAgencyId: z.string().optional(),
  triggerFolder: z.string().optional(),
  enableDirectChat: z.boolean().optional().default(false),
});

export const UpdateAgencySchema = z.object({
  id: z.uuid(),
  name: z.string().min(1).optional(),
  description: z.string().min(1).optional(),
  outputPath: z.string().min(1).optional(),
  outputFormat: OutputFormatEnum.optional(),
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

const StepOutputSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    description: z.string().nullable().optional(),
    order: z.number().optional(),
    agent: z.object({ id: z.string(), name: z.string() }).nullable().optional(),
  });

const AgencyRefSchema = z.object({ id: z.string(), name: z.string() });

const AgencyOutputSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string(),
  outputPath: z.string().nullable().optional(),
  outputFormat: z.string().optional(),
  parentAgencyId: z.string().nullable().optional(),
  triggerFolder: z.string().nullable().optional(),
  enableDirectChat: z.boolean(),
  steps: z.array(StepOutputSchema).optional(),
  parentAgency: AgencyRefSchema.nullable().optional(),
  childAgencies: z.array(AgencyRefSchema).optional(),
});

export type AgencyDto = z.infer<typeof AgencyOutputSchema>;

export const MutationCreateAgencyInput = CreateAgencySchema;
export const MutationCreateAgencyOutput = AgencyOutputSchema;

export const MutationUpdateAgencyInput = UpdateAgencySchema;
export const MutationUpdateAgencyOutput = AgencyOutputSchema.nullable();

export const MutationDeleteAgencyInput = z.string();
export const MutationDeleteAgencyOutput = z.void();

export const QueryAgenciesOutput = z.array(AgencyOutputSchema);

export const QueryAgencyByIdInput = z.string();
export const QueryAgencyByIdOutput = AgencyOutputSchema.nullable();

export const MutationExecuteAgencyInput = ExecuteAgencySchema;

export const MutationWriteAgencyOutputInput = z.object({
  agencyId: z.string().uuid(),
  output: z.string(),
});
export type WriteAgencyOutputInput = z.infer<typeof MutationWriteAgencyOutputInput>;
