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
  subAgencyId: z.uuid().optional(),
  numberOfReexecutions: z.number().optional(),
});

export type CreateStepInput = z.infer<typeof CreateStepSchema>;
export type UpdateStepInput = z.infer<typeof UpdateStepSchema>;

export const StepSchema = CreateStepSchema.extend({
  id: z.uuid(),
}).loose();

export type StepDto = z.infer<typeof StepSchema>;

export const MutationCreateStep = {
  input: CreateStepSchema,
  output: StepSchema,
};

export const MutationUpdateStep = {
  input: UpdateStepSchema,
  output: StepSchema,
};

export const MutationDeleteStep = {
  input: z.string(),
  output: StepSchema,
};

export const QuerySteps = {
  output: StepSchema,
};

export const QueryStepById = {
  input: z.string(),
  output: StepSchema,
};

export const QueryStepsByAgency = {
  input: z.string(),
  output: StepSchema,
};

export const ExecuteStepSequenceSchema = z.object({
  agencyId: z.uuid(),
  initialInput: z.string(),
});

export type ExecuteStepSequenceInput = z.infer<typeof ExecuteStepSequenceSchema>;

export const MutationExecuteStepSequence = {
  input: ExecuteStepSequenceSchema,
  output: z.string(),
};
