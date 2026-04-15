import { z } from 'zod';
import { StepResponseDto } from '../../inbound/response-dtos/step.response-dto';

export namespace StepDto {
  export const CreateInput = z.object({
    agencyId: z.uuid(),
    agentId: z.uuid().optional(),
    subAgencyId: z.uuid().optional(),
    name: z.string().min(1),
    description: z.string().optional(),
    order: z.number().optional(),
    parentId: z.uuid().optional(),
    numberOfReexecutions: z.number().optional(),
    isQualityGate: z.boolean().optional(),
    returnToStepId: z.uuid().optional(),
    maxRetries: z.number().int().min(1).max(10).optional(),
  });

  export const UpdateInput = z.object({
    id: z.uuid(),
    name: z.string().min(1).optional(),
    description: z.string().optional(),
    order: z.number().optional(),
    agentId: z.uuid().optional(),
    subAgencyId: z.uuid().nullable().optional(),
    numberOfReexecutions: z.number().optional(),
    isQualityGate: z.boolean().optional(),
    returnToStepId: z.uuid().nullable().optional(),
    maxRetries: z.number().int().min(1).max(10).optional(),
  });

  export const ExecuteStepSequenceInput = z.object({
    agencyId: z.uuid(),
    initialInput: z.string(),
  });

  export const MutationCreateStepInput = CreateInput;
  export const MutationUpdateStepInput = UpdateInput;
  export const MutationDeleteStepInput = z.string();
  export const MutationExecuteStepSequenceInput = ExecuteStepSequenceInput;
  export const QueryStepByIdInput = z.string();
  export const QueryStepsByAgencyInput = z.string();
}

export type CreateStepInput = z.infer<typeof StepDto.CreateInput>;
export type UpdateStepInput = z.infer<typeof StepDto.UpdateInput>;
export type ExecuteStepSequenceInput = z.infer<typeof StepDto.ExecuteStepSequenceInput>;

// tRPC re-exports: expose namespace members as top-level consts
export const CreateStepSchema = StepDto.CreateInput;
export const UpdateStepSchema = StepDto.UpdateInput;
export const ExecuteStepSequenceSchema = StepDto.ExecuteStepSequenceInput;
export const MutationCreateStepInput = StepDto.MutationCreateStepInput;
export const MutationUpdateStepInput = StepDto.MutationUpdateStepInput;
export const MutationDeleteStepInput = StepDto.MutationDeleteStepInput;
export const MutationExecuteStepSequenceInput = StepDto.MutationExecuteStepSequenceInput;
export const QueryStepByIdInput = StepDto.QueryStepByIdInput;
export const QueryStepsByAgencyInput = StepDto.QueryStepsByAgencyInput;

// Backward-compat output re-exports for generated tRPC clients.
export const MutationCreateStepOutput = StepResponseDto.MutationCreateStepOutput;
export const MutationUpdateStepOutput = StepResponseDto.MutationUpdateStepOutput;
export const MutationDeleteStepOutput = StepResponseDto.MutationDeleteStepOutput;
export const MutationExecuteStepSequenceOutput = StepResponseDto.MutationExecuteStepSequenceOutput;
export const QueryStepsOutput = StepResponseDto.QueryStepsOutput;
export const QueryStepByIdOutput = StepResponseDto.QueryStepByIdOutput;
export const QueryStepsByAgencyOutput = StepResponseDto.QueryStepsByAgencyOutput;
export const StepOutputSchema = StepResponseDto.StepResponse;

// Backward-compat type re-exports for client consumers.
export type { StepResponse as StepDto } from '../../inbound/response-dtos/step.response-dto';
