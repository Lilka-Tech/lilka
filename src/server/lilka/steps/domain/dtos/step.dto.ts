import { z } from 'zod';

export class StepDtoHelper {
  static CreateStepSchema = z.object({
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

  static UpdateStepSchema = z.object({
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

  static StepOutputSchema = z.object({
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

  static MutationCreateStepInput = StepDtoHelper.CreateStepSchema;
  static MutationCreateStepOutput = StepDtoHelper.StepOutputSchema;

  static MutationUpdateStepInput = StepDtoHelper.UpdateStepSchema;
  static MutationUpdateStepOutput = StepDtoHelper.StepOutputSchema.nullable();

  static MutationDeleteStepInput = z.string();
  static MutationDeleteStepOutput = z.any();

  static QueryStepsOutput = z.object({
    data: z.array(StepDtoHelper.StepOutputSchema),
    total: z.number(),
  });

  static QueryStepByIdInput = z.string();
  static QueryStepByIdOutput = StepDtoHelper.StepOutputSchema.nullable();

  static QueryStepsByAgencyInput = z.string();
  static QueryStepsByAgencyOutput = z.array(StepDtoHelper.StepOutputSchema);

  static ExecuteStepSequenceSchema = z.object({
    agencyId: z.uuid(),
    initialInput: z.string(),
  });

  static MutationExecuteStepSequenceInput = StepDtoHelper.ExecuteStepSequenceSchema;
  static MutationExecuteStepSequenceOutput = z.string();
}

export type CreateStepInput = z.infer<typeof StepDtoHelper.CreateStepSchema>;
export type UpdateStepInput = z.infer<typeof StepDtoHelper.UpdateStepSchema>;
export type StepDto = z.infer<typeof StepDtoHelper.StepOutputSchema>;
export type ExecuteStepSequenceInput = z.infer<typeof StepDtoHelper.ExecuteStepSequenceSchema>;


// tRPC re-exports: expose Helper members as top-level consts
export const CreateStepSchema = StepDtoHelper.CreateStepSchema;
export const ExecuteStepSequenceSchema = StepDtoHelper.ExecuteStepSequenceSchema;
export const MutationCreateStepInput = StepDtoHelper.MutationCreateStepInput;
export const MutationCreateStepOutput = StepDtoHelper.MutationCreateStepOutput;
export const MutationDeleteStepInput = StepDtoHelper.MutationDeleteStepInput;
export const MutationDeleteStepOutput = StepDtoHelper.MutationDeleteStepOutput;
export const MutationExecuteStepSequenceInput = StepDtoHelper.MutationExecuteStepSequenceInput;
export const MutationExecuteStepSequenceOutput = StepDtoHelper.MutationExecuteStepSequenceOutput;
export const MutationUpdateStepInput = StepDtoHelper.MutationUpdateStepInput;
export const MutationUpdateStepOutput = StepDtoHelper.MutationUpdateStepOutput;
export const QueryStepByIdInput = StepDtoHelper.QueryStepByIdInput;
export const QueryStepByIdOutput = StepDtoHelper.QueryStepByIdOutput;
export const QueryStepsByAgencyInput = StepDtoHelper.QueryStepsByAgencyInput;
export const QueryStepsByAgencyOutput = StepDtoHelper.QueryStepsByAgencyOutput;
export const QueryStepsOutput = StepDtoHelper.QueryStepsOutput;
export const StepOutputSchema = StepDtoHelper.StepOutputSchema;
export const UpdateStepSchema = StepDtoHelper.UpdateStepSchema;
