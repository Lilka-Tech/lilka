import { z } from 'zod';

export const CreateStepSchema = z.object({
  agencyId: z.uuid(),
  agentId: z.uuid().optional(),
  subAgencyId: z.uuid().optional(),
  name: z.string().min(1),
  description: z.string().optional(),
  order: z.number().optional(),
  parentId: z.uuid().optional(),
  numberOfReexecutions: z.number().optional(),
});

export const UpdateStepSchema = z.object({
  id: z.uuid(),
  name: z.string().min(1).optional(),
  description: z.string().optional(),
  order: z.number().optional(),
  agentId: z.uuid().optional(),
  subAgencyId: z.uuid().nullable().optional(),
  numberOfReexecutions: z.number().optional(),
});

export type CreateStepInput = z.infer<typeof CreateStepSchema>;
export type UpdateStepInput = z.infer<typeof UpdateStepSchema>;

// Output schema matches the entity shape with loaded relations
const StepOutputSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    description: z.string().nullable().optional(),
    order: z.number(),
    numberOfReexecutions: z.number().nullable().optional(),
    agency: z.any().optional(),
    agent: z.any().nullable().optional(),
    subAgency: z.any().nullable().optional(),
    parent: z.any().nullable().optional(),
    parallelChildren: z.array(z.any()).optional(),
  })
  .passthrough();

export type StepDto = z.infer<typeof StepOutputSchema>;

export const MutationCreateStepInput = CreateStepSchema;
export const MutationCreateStepOutput = StepOutputSchema;

export const MutationUpdateStepInput = UpdateStepSchema;
export const MutationUpdateStepOutput = StepOutputSchema.nullable();

export const MutationDeleteStepInput = z.string();
export const MutationDeleteStepOutput = z.any();

export const QueryStepsOutput = z.object({
  data: z.array(StepOutputSchema),
  total: z.number(),
});

export const QueryStepByIdInput = z.string();
export const QueryStepByIdOutput = StepOutputSchema.nullable();

export const QueryStepsByAgencyInput = z.string();
export const QueryStepsByAgencyOutput = z.array(StepOutputSchema);

export const ExecuteStepSequenceSchema = z.object({
  agencyId: z.uuid(),
  initialInput: z.string(),
});

export type ExecuteStepSequenceInput = z.infer<typeof ExecuteStepSequenceSchema>;

export const MutationExecuteStepSequenceInput = ExecuteStepSequenceSchema;
export const MutationExecuteStepSequenceOutput = z.string();
