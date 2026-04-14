import { z } from 'zod';

export class AgencyDtoHelper {
  static OutputFormatEnum = z.enum(['md', 'txt', 'json']);

  static CreateAgencySchema = z.object({
    name: z.string().min(1),
    description: z.string().min(1),
    outputPath: z.string().min(1).optional(),
    outputFormat: AgencyDtoHelper.OutputFormatEnum.optional().default('md'),
    parentAgencyId: z.string().optional(),
    triggerFolder: z.string().optional(),
    enableDirectChat: z.boolean().optional().default(false),
  });

  static UpdateAgencySchema = z.object({
    id: z.uuid(),
    name: z.string().min(1).optional(),
    description: z.string().min(1).optional(),
    outputPath: z.string().min(1).optional(),
    outputFormat: AgencyDtoHelper.OutputFormatEnum.optional(),
    parentAgencyId: z.string().optional().nullable(),
    triggerFolder: z.string().optional().nullable(),
    enableDirectChat: z.boolean().optional(),
  });

  static StepOutputSchema = z.object({
    id: z.string(),
    name: z.string(),
    description: z.string().nullable().optional(),
    order: z.number().optional(),
    agent: z.object({ id: z.string(), name: z.string() }).nullable().optional(),
  });

  static AgencyRefSchema = z.object({ id: z.string(), name: z.string() });

  static AgencyOutputSchema = z.object({
    id: z.string(),
    name: z.string(),
    description: z.string(),
    outputPath: z.string().nullable().optional(),
    outputFormat: z.string().optional(),
    parentAgencyId: z.string().nullable().optional(),
    triggerFolder: z.string().nullable().optional(),
    enableDirectChat: z.boolean(),
    steps: z.array(AgencyDtoHelper.StepOutputSchema).optional(),
    parentAgency: AgencyDtoHelper.AgencyRefSchema.nullable().optional(),
    childAgencies: z.array(AgencyDtoHelper.AgencyRefSchema).optional(),
  });

  static WriteAgencyOutputInputSchema = z.object({
    agencyId: z.uuid(),
    output: z.string(),
  });

  static MutationCreateAgencyInput = AgencyDtoHelper.CreateAgencySchema;
  static MutationCreateAgencyOutput = AgencyDtoHelper.AgencyOutputSchema;

  static MutationUpdateAgencyInput = AgencyDtoHelper.UpdateAgencySchema;
  static MutationUpdateAgencyOutput = AgencyDtoHelper.AgencyOutputSchema.nullable();

  static MutationDeleteAgencyInput = z.string();
  static MutationDeleteAgencyOutput = z.void();

  static QueryAgenciesOutput = z.array(AgencyDtoHelper.AgencyOutputSchema);

  static QueryAgencyByIdInput = z.string();
  static QueryAgencyByIdOutput = AgencyDtoHelper.AgencyOutputSchema.nullable();

  static MutationWriteAgencyOutputInput = AgencyDtoHelper.WriteAgencyOutputInputSchema;
}

export const CreateAgencySchema = AgencyDtoHelper.CreateAgencySchema;
export const UpdateAgencySchema = AgencyDtoHelper.UpdateAgencySchema;
export const AgencyOutputSchema = AgencyDtoHelper.AgencyOutputSchema;
export const StepOutputSchema = AgencyDtoHelper.StepOutputSchema;
export const AgencyRefSchema = AgencyDtoHelper.AgencyRefSchema;
export const WriteAgencyOutputInputSchema = AgencyDtoHelper.WriteAgencyOutputInputSchema;

export const MutationCreateAgencyInput = AgencyDtoHelper.MutationCreateAgencyInput;
export const MutationCreateAgencyOutput = AgencyDtoHelper.MutationCreateAgencyOutput;
export const MutationUpdateAgencyInput = AgencyDtoHelper.MutationUpdateAgencyInput;
export const MutationUpdateAgencyOutput = AgencyDtoHelper.MutationUpdateAgencyOutput;
export const MutationDeleteAgencyInput = AgencyDtoHelper.MutationDeleteAgencyInput;
export const MutationDeleteAgencyOutput = AgencyDtoHelper.MutationDeleteAgencyOutput;
export const QueryAgenciesOutput = AgencyDtoHelper.QueryAgenciesOutput;
export const QueryAgencyByIdInput = AgencyDtoHelper.QueryAgencyByIdInput;
export const QueryAgencyByIdOutput = AgencyDtoHelper.QueryAgencyByIdOutput;
export const MutationWriteAgencyOutputInput = AgencyDtoHelper.MutationWriteAgencyOutputInput;

export type CreateAgencyInput = z.infer<typeof AgencyDtoHelper.CreateAgencySchema>;
export type UpdateAgencyInput = z.infer<typeof AgencyDtoHelper.UpdateAgencySchema>;
export type AgencyDto = z.infer<typeof AgencyDtoHelper.AgencyOutputSchema>;
export type StepOutputDto = z.infer<typeof AgencyDtoHelper.StepOutputSchema>;
export type AgencyRefDto = z.infer<typeof AgencyDtoHelper.AgencyRefSchema>;
export type WriteAgencyOutputInput = z.infer<typeof AgencyDtoHelper.WriteAgencyOutputInputSchema>;


// tRPC re-exports: expose Helper members as top-level consts
export const OutputFormatEnum = AgencyDtoHelper.OutputFormatEnum;
