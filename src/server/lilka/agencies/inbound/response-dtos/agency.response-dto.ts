import { z } from 'zod';

export namespace AgencyResponseDto {
  export const StepRef = z.object({
    id: z.string(),
    name: z.string(),
    description: z.string().nullable().optional(),
    order: z.number().optional(),
    agent: z.object({ id: z.string(), name: z.string() }).nullable().optional(),
    subAgency: z.object({ id: z.string(), name: z.string() }).nullable().optional(),
    parentId: z.string().nullable().optional(),
    numberOfReexecutions: z.number().nullable().optional(),
    isQualityGate: z.boolean().optional(),
    returnToStepId: z.string().nullable().optional(),
    maxRetries: z.number().optional(),
    parallelChildren: z.array(z.any()).optional(),
  });

  export const AgencyRef = z.object({ id: z.string(), name: z.string() });

  export const AgencyResponse = z.object({
    id: z.string(),
    name: z.string(),
    description: z.string(),
    emoji: z.string().nullable().optional(),
    outputPath: z.string().nullable().optional(),
    outputFormat: z.string().optional(),
    parentAgencyId: z.string().nullable().optional(),
    triggerFolder: z.string().nullable().optional(),
    steps: z.array(StepRef).optional(),
    parentAgency: AgencyRef.nullable().optional(),
    childAgencies: z.array(AgencyRef).optional(),
  });

  export const AgencyListResponse = z.array(AgencyResponse);

  export const MutationCreateAgencyOutput = AgencyResponse;
  export const MutationUpdateAgencyOutput = AgencyResponse.nullable();
  export const MutationDeleteAgencyOutput = z.void();
  export const QueryAgenciesOutput = AgencyListResponse;
  export const QueryAgencyByIdOutput = AgencyResponse.nullable();
}

export type AgencyResponse = z.infer<typeof AgencyResponseDto.AgencyResponse>;
export type AgencyRefResponse = z.infer<typeof AgencyResponseDto.AgencyRef>;
export type StepRefResponse = z.infer<typeof AgencyResponseDto.StepRef>;
