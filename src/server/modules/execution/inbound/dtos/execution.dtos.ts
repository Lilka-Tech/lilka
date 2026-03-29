import { z } from 'zod';

export const MakeExecutionSchema = z
  .object({
    type: z.enum(['agency', 'step', 'command', 'raw', 'subagent']),
    agencyId: z.uuid().optional(),
    stepId: z.uuid().optional(),
    commandId: z.uuid().optional(),
    taskId: z.uuid().optional(),
    input: z.string().optional(),
    output: z.string().optional(),
  })
  .refine(
    (data) =>
      data.type === 'raw' ||
      data.type === 'subagent' ||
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

export const ExecutionSchema = z
  .object({
    id: z.uuid(),
    type: z.enum(['agency', 'step', 'command', 'raw', 'subagent']),
    agencyId: z.uuid().nullish(),
    stepId: z.uuid().nullish(),
    commandId: z.uuid().nullish(),
    taskId: z.uuid().nullish(),
    input: z.string().nullish(),
    output: z.string().nullish(),
    createdAt: z.coerce.date(),
  })
  .loose();

export type ExecutionDto = z.infer<typeof ExecutionSchema>;

export const MutationMakeExecutionInput = MakeExecutionSchema;
export const MutationMakeExecutionOutput = ExecutionSchema;

export const QueryExecutionHistoriesInput = z.object({
  take: z.number().optional().default(20),
  offset: z.number().optional().default(0),
});
export const QueryExecutionHistoriesOutput = ExecutionSchema.array();

export const QueryExecutionByIdInput = z.uuid();
export const QueryExecutionByIdOutput = ExecutionSchema;

export const QueryExecutionByAgencyInput = z.object({
  agencyId: z.uuid(),
  take: z.number().optional().default(20),
  offset: z.number().optional().default(0),
});
export const QueryExecutionByAgencyOutput = ExecutionSchema.array();

export const QueryExecutionByTypeInput = z.object({
  type: z.enum(['agency', 'step', 'command', 'raw', 'subagent']),
  take: z.number().optional().default(20),
  offset: z.number().optional().default(0),
});
export const QueryExecutionByTypeOutput = ExecutionSchema.array();

export const QueryExecutionByTaskInput = z.object({
  taskId: z.uuid(),
  take: z.number().optional().default(50),
  offset: z.number().optional().default(0),
});
export const QueryExecutionByTaskOutput = z.array(ExecutionSchema);
