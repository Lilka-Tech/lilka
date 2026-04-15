import { z } from 'zod';
import { AgencyResponseDto } from '../../inbound/response-dtos/agency.response-dto';

export namespace AgencyDto {
  export const OutputFormatEnum = z.enum(['md', 'txt', 'json']);

  export const CreateInput = z.object({
    name: z.string().min(1),
    description: z.string().min(1),
    outputPath: z.string().min(1).optional(),
    outputFormat: OutputFormatEnum.optional().default('md'),
    parentAgencyId: z.string().optional(),
    triggerFolder: z.string().optional(),
    enableDirectChat: z.boolean().optional().default(false),
  });

  export const UpdateInput = z.object({
    id: z.uuid(),
    name: z.string().min(1).optional(),
    description: z.string().min(1).optional(),
    outputPath: z.string().min(1).optional(),
    outputFormat: OutputFormatEnum.optional(),
    parentAgencyId: z.string().optional().nullable(),
    triggerFolder: z.string().optional().nullable(),
    enableDirectChat: z.boolean().optional(),
  });

  export const WriteOutputInput = z.object({
    agencyId: z.uuid(),
    output: z.string(),
  });

  export const MutationCreateAgencyInput = CreateInput;
  export const MutationUpdateAgencyInput = UpdateInput;
  export const MutationDeleteAgencyInput = z.string();
  export const MutationWriteAgencyOutputInput = WriteOutputInput;
  export const QueryAgencyByIdInput = z.string();
}

export type CreateAgencyInput = z.infer<typeof AgencyDto.CreateInput>;
export type UpdateAgencyInput = z.infer<typeof AgencyDto.UpdateInput>;
export type WriteAgencyOutputInput = z.infer<typeof AgencyDto.WriteOutputInput>;

// Backward-compat type re-exports for client consumers.
export type { AgencyResponse as AgencyDto } from '../../inbound/response-dtos/agency.response-dto';

// tRPC re-exports: expose namespace members as top-level consts
export const OutputFormatEnum = AgencyDto.OutputFormatEnum;
export const CreateAgencySchema = AgencyDto.CreateInput;
export const UpdateAgencySchema = AgencyDto.UpdateInput;
export const WriteAgencyOutputInputSchema = AgencyDto.WriteOutputInput;
export const MutationCreateAgencyInput = AgencyDto.MutationCreateAgencyInput;
export const MutationUpdateAgencyInput = AgencyDto.MutationUpdateAgencyInput;
export const MutationDeleteAgencyInput = AgencyDto.MutationDeleteAgencyInput;
export const MutationWriteAgencyOutputInput = AgencyDto.MutationWriteAgencyOutputInput;
export const QueryAgencyByIdInput = AgencyDto.QueryAgencyByIdInput;

// Backward-compat output re-exports (response schemas) for generated tRPC clients.
export const MutationCreateAgencyOutput = AgencyResponseDto.MutationCreateAgencyOutput;
export const MutationUpdateAgencyOutput = AgencyResponseDto.MutationUpdateAgencyOutput;
export const MutationDeleteAgencyOutput = AgencyResponseDto.MutationDeleteAgencyOutput;
export const QueryAgenciesOutput = AgencyResponseDto.QueryAgenciesOutput;
export const QueryAgencyByIdOutput = AgencyResponseDto.QueryAgencyByIdOutput;
export const AgencyOutputSchema = AgencyResponseDto.AgencyResponse;
export const AgencyRefSchema = AgencyResponseDto.AgencyRef;
export const StepOutputSchema = AgencyResponseDto.StepRef;
