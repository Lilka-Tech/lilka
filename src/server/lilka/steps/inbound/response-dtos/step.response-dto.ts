import { z } from 'zod';

export namespace StepResponseDto {
  export const StepResponse = z.object({
    id: z.string(),
    name: z.string(),
    description: z.string().nullable().optional(),
    order: z.number(),
    numberOfReexecutions: z.number().nullable().optional(),
    agencyId: z.string().optional(),
    agentId: z.string().nullable().optional(),
    subAgencyId: z.string().nullable().optional(),
    parentId: z.string().nullable().optional(),
    isQualityGate: z.boolean().optional(),
    returnToStepId: z.string().nullable().optional(),
    maxRetries: z.number().optional(),
    parallelChildren: z.array(z.any()).optional(),
  });

  export const StepListResponse = z.array(StepResponse);

  export const StepPagedListResponse = z.object({
    data: StepListResponse,
    total: z.number(),
  });

  export const MutationCreateStepOutput = StepResponse;
  export const MutationUpdateStepOutput = StepResponse.nullable();
  export const MutationDeleteStepOutput = z.any();
  export const MutationExecuteStepSequenceOutput = z.string();
  export const QueryStepsOutput = StepPagedListResponse;
  export const QueryStepByIdOutput = StepResponse.nullable();
  export const QueryStepsByAgencyOutput = StepListResponse;
}

export type StepResponse = z.infer<typeof StepResponseDto.StepResponse>;
