import { z } from 'zod';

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
    agentId: z.uuid().nullable().optional(),
    subAgencyId: z.uuid().nullable().optional(),
    parentId: z.uuid().nullable().optional(),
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

export const CreateStepSchema = StepDto.CreateInput;
export const UpdateStepSchema = StepDto.UpdateInput;
export const ExecuteStepSequenceSchema = StepDto.ExecuteStepSequenceInput;
export const MutationCreateStepInput = StepDto.MutationCreateStepInput;
export const MutationUpdateStepInput = StepDto.MutationUpdateStepInput;
export const MutationDeleteStepInput = StepDto.MutationDeleteStepInput;
export const MutationExecuteStepSequenceInput = StepDto.MutationExecuteStepSequenceInput;
export const QueryStepByIdInput = StepDto.QueryStepByIdInput;
export const QueryStepsByAgencyInput = StepDto.QueryStepsByAgencyInput;

export const StepCreateDataSchema = z.object({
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
export type StepCreateData = z.infer<typeof StepCreateDataSchema>;

export const StepUpdateDataSchema = z.object({
  id: z.string(),
  name: z.string().optional(),
  description: z.string().optional(),
  order: z.number().optional(),
  agentId: z.string().nullable().optional(),
  subAgencyId: z.string().nullable().optional(),
  parentId: z.string().nullable().optional(),
  numberOfReexecutions: z.number().optional(),
  isQualityGate: z.boolean().optional(),
  returnToStepId: z.string().nullable().optional(),
  maxRetries: z.number().optional(),
});
export type StepUpdateData = z.infer<typeof StepUpdateDataSchema>;
