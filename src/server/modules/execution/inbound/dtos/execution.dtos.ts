import { z } from 'zod';

export const MakeExecutionSchema = z
  .object({
    type: z.enum(['agency', 'step', 'command', 'raw']),
    agencyId: z.uuid().optional(),
    stepId: z.uuid().optional(),
    commandId: z.uuid().optional(),
    input: z.string().optional(),
    output: z.string().optional(),
  })
  .refine(
    (data) =>
      data.type === 'raw' ||
      (data.type === 'agency' && data.agencyId) ||
      (data.type === 'step' && data.stepId) ||
      (data.type === 'command' && data.commandId),
    { message: 'Must provide appropriate ID based on type' },
  );

export const CompleteExecutionSchema = z.object({
  output: z.string(),
});

export const FailExecutionSchema = z.object({
  error: z.string(),
});

export type MakeExecutionInput = z.infer<typeof MakeExecutionSchema>;
export type CompleteExecutionInput = z.infer<typeof CompleteExecutionSchema>;
export type FailExecutionInput = z.infer<typeof FailExecutionSchema>;

export const ExecutionSchema = MakeExecutionSchema.extend({
  id: z.uuid(),
  createdAt: z.date(),
}).loose();

export type ExecutionDto = z.infer<typeof ExecutionSchema>;

export const MutationMakeExecution = {
  input: MakeExecutionSchema,
  output: ExecutionSchema,
};

export const QueryExecutionHistories = {
  input: z.object({
    take: z.number().optional().default(20),
    offset: z.number().optional().default(0),
  }),
  output: ExecutionSchema.array(),
};

export const QueryExecutionById = {
  input: z.uuid(),
  output: ExecutionSchema,
};

export const QueryExecutionByAgency = {
  input: z.object({
    agencyId: z.uuid(),
    take: z.number().optional().default(20),
    offset: z.number().optional().default(0),
  }),
  output: ExecutionSchema.array(),
};

export const QueryExecutionByType = {
  input: z.object({
    type: z.enum(['agency', 'step', 'command', 'raw']),
    take: z.number().optional().default(20),
    offset: z.number().optional().default(0),
  }),
  output: ExecutionSchema.array(),
};
