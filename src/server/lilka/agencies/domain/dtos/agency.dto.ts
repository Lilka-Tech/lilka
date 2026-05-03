import { z } from 'zod';

export namespace AgencyDto {
  export const OutputFormatEnum = z.enum(['md', 'txt', 'json']);

  export const CreateInput = z.object({
    name: z.string().min(1),
    description: z.string().min(1),
    emoji: z.string().trim().min(1).max(16).optional(),
    outputPath: z.string().min(1).optional(),
    outputFormat: OutputFormatEnum.optional().default('md'),
    parentAgencyId: z.string().optional(),
    triggerFolder: z.string().optional(),
  });

  export const UpdateInput = z.object({
    id: z.uuid(),
    name: z.string().min(1).optional(),
    description: z.string().min(1).optional(),
    emoji: z.string().trim().min(1).max(16).nullable().optional(),
    outputPath: z.string().min(1).optional(),
    outputFormat: OutputFormatEnum.optional(),
    parentAgencyId: z.string().optional().nullable(),
    triggerFolder: z.string().optional().nullable(),
  });

  export const WriteOutputInput = z.object({
    agencyId: z.uuid(),
    output: z.string(),
  });

  export const MutationCreateAgencyInput = CreateInput;
  export const MutationUpdateAgencyInput = UpdateInput;
  export const MutationDeleteAgencyInput = z.object({ id: z.uuid() });
  export const MutationWriteAgencyOutputInput = WriteOutputInput;
  export const QueryAgencyByIdInput = z.object({ id: z.uuid() });
}

export type CreateAgencyInput = z.infer<typeof AgencyDto.CreateInput>;
export type UpdateAgencyInput = z.infer<typeof AgencyDto.UpdateInput>;
export type WriteAgencyOutputInput = z.infer<typeof AgencyDto.WriteOutputInput>;

export const OutputFormatEnum = AgencyDto.OutputFormatEnum;
export const CreateAgencySchema = AgencyDto.CreateInput;
export const UpdateAgencySchema = AgencyDto.UpdateInput;
export const WriteAgencyOutputInputSchema = AgencyDto.WriteOutputInput;
export const MutationCreateAgencyInput = AgencyDto.MutationCreateAgencyInput;
export const MutationUpdateAgencyInput = AgencyDto.MutationUpdateAgencyInput;
export const MutationDeleteAgencyInput = AgencyDto.MutationDeleteAgencyInput;
export const MutationWriteAgencyOutputInput = AgencyDto.MutationWriteAgencyOutputInput;
export const QueryAgencyByIdInput = AgencyDto.QueryAgencyByIdInput;

export type AgencyCreateData = z.infer<typeof AgencyDto.CreateInput>;
export type AgencyUpdateData = z.infer<typeof AgencyDto.UpdateInput>;

export const StepCreatePayloadSchema = z.object({
  agencyId: z.string(),
  agentId: z.string().optional(),
  subAgencyId: z.string().optional(),
  name: z.string(),
  description: z.string().optional(),
  order: z.number().optional(),
  parentId: z.string().optional(),
  numberOfReexecutions: z.number().optional(),
  isQualityGate: z.boolean().optional(),
  returnToStepId: z.string().optional(),
  maxRetries: z.number().optional(),
});
export type StepCreatePayload = z.infer<typeof StepCreatePayloadSchema>;

export const CreatedStepRefSchema = z.object({ id: z.string() });
export type CreatedStepRef = z.infer<typeof CreatedStepRefSchema>;

export const AgencyStepViewSchema = z.object({
  id: z.string(),
  agencyId: z.string(),
  name: z.string(),
  description: z.string().optional(),
  order: z.number(),
  agent: z.object({ id: z.string(), name: z.string() }).nullable(),
  subAgency: z.object({ id: z.string(), name: z.string() }).nullable(),
  parentId: z.string().nullable().optional(),
  numberOfReexecutions: z.number().nullable().optional(),
  isQualityGate: z.boolean().optional(),
  returnToStepId: z.string().nullable().optional(),
  maxRetries: z.number().optional(),
  parallelChildren: z.array(z.any()).optional(),
});
export type AgencyStepView = z.infer<typeof AgencyStepViewSchema>;
