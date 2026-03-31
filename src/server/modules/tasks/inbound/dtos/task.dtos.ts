import { z } from 'zod';

export const TaskTypeEnum = z.enum(['raw', 'agency', 'step', 'command', 'subagent']);
export const TaskStatusEnum = z.enum(['pending', 'running', 'completed', 'failed']);

export const CreateTaskSchema = z.object({
  type: TaskTypeEnum,
  input: z.string().optional(),
  agencyId: z.uuid().optional(),
  stepId: z.uuid().optional(),
  commandId: z.uuid().optional(),
  targetStepId: z.uuid().optional(),
  dependsOnTaskId: z.uuid().optional(),
});

export type CreateTaskInput = z.infer<typeof CreateTaskSchema>;

export const UpdateTaskSchema = z.object({
  id: z.uuid(),
  input: z.string().optional(),
  output: z.string().nullable().optional(),
  targetStepId: z.uuid().optional(),
  dependsOnTaskId: z.uuid().optional(),
  status: TaskStatusEnum.optional(),
});

export type UpdateTaskInput = z.infer<typeof UpdateTaskSchema>;

export const TaskSchema = z.object({
  id: z.string(),
  type: TaskTypeEnum,
  status: TaskStatusEnum,
  input: z.string().nullable(),
  output: z.string().nullable().optional(),
  agencyId: z.string().nullable().optional(),
  stepId: z.string().nullable().optional(),
  commandId: z.string().nullable().optional(),
  targetStepId: z.string().nullable().optional(),
  dependsOnTaskId: z.string().nullable().optional(),
  completedStepIds: z.array(z.string()).nullish(),
  totalTokens: z.number().optional(),
  promptTokens: z.number().optional(),
  completionTokens: z.number().optional(),
  totalCost: z.number().optional(),
  createdAt: z.coerce.date(),
  updatedAt: z.coerce.date().optional(),
});

export type TaskDto = z.infer<typeof TaskSchema>;

export const QueryTasksInput = z.object({
  type: TaskTypeEnum.optional(),
  status: TaskStatusEnum.optional(),
  agencyId: z.uuid().optional(),
  take: z.number().optional(),
  offset: z.number().optional(),
}).optional();

export const MutationCreateTaskInput = CreateTaskSchema;
export const MutationCreateTaskOutput = TaskSchema.nullable();

export const MutationCreateTasksInput = z.array(CreateTaskSchema);
export const MutationCreateTasksOutput = z.array(TaskSchema);

export const MutationUpdateTaskInput = UpdateTaskSchema;
export const MutationUpdateTaskOutput = TaskSchema;

export const MutationDeleteTaskInput = z.string();
export const MutationDeleteTaskOutput = TaskSchema;

export const QueryTasksOutput = z.array(TaskSchema);

export const QueryTaskByIdInput = z.string();
export const QueryTaskByIdOutput = TaskSchema.nullable();

export const QueryTasksByAgencyInput = z.string();
export const QueryTasksByAgencyOutput = z.array(TaskSchema);

export const QueryTasksByStatusInput = TaskStatusEnum;
export const QueryTasksByStatusOutput = z.array(TaskSchema);

export const SubscriptionTasksUpdatedInput = z.string();
export const SubscriptionTasksUpdatedOutput = TaskSchema;

export const MutationRetryTaskInput = z.uuid();
export const MutationRetryTaskOutput = TaskSchema.nullable();

export const TaskProgressChunkSchema = z.object({
  taskId: z.string(),
  stepId: z.string().optional(),
  stepName: z.string().optional(),
  type: z.enum(['text-delta', 'reasoning', 'tool-call', 'tool-result', 'step-start', 'step-done', 'quality-gate-result', 'error', 'usage']),
  text: z.string().optional(),
  promptTokens: z.number().optional(),
  completionTokens: z.number().optional(),
  totalTokens: z.number().optional(),
  totalCost: z.number().optional(),
  toolName: z.string().optional(),
  args: z.any().optional(),
  result: z.any().optional(),
  passed: z.boolean().optional(),
  feedback: z.string().optional(),
  attempt: z.number().optional(),
  maxRetries: z.number().optional(),
  returnToStepId: z.string().optional(),
});

export const SubscriptionTaskProgressInput = z.uuid();
export const SubscriptionTaskProgressOutput = TaskProgressChunkSchema;
