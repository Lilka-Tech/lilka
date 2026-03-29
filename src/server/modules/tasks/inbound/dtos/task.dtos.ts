import { z } from 'zod';

export const TaskStatusEnum = z.enum(['pending', 'running', 'completed', 'failed']);

export const CreateTaskSchema = z.object({
  agencyId: z.uuid(),
  input: z.string().min(1),
  targetStepId: z.uuid().optional(),
  dependsOnTaskId: z.uuid().optional(),
});

export const UpdateTaskSchema = z.object({
  id: z.uuid(),
  input: z.string().optional(),
  output: z.string().nullable().optional(),
  targetStepId: z.uuid().optional(),
  dependsOnTaskId: z.uuid().optional(),
  status: TaskStatusEnum.optional(),
});

export type CreateTaskInput = z.infer<typeof CreateTaskSchema>;
export type UpdateTaskInput = z.infer<typeof UpdateTaskSchema>;

export const TaskSchema = z
  .object({
    id: z.string(),
    agencyId: z.string(),
    input: z.string(),
    output: z.string().nullable().optional(),
    status: TaskStatusEnum,
    createdAt: z.coerce.date(),
    targetStepId: z.string().nullable().optional(),
    dependsOnTaskId: z.string().nullable().optional(),
    completedStepIds: z.array(z.string()).nullish(),
  });

export type TaskDto = z.infer<typeof TaskSchema>;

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

export const MutationRetryTaskInput = z.string().uuid();
export const MutationRetryTaskOutput = TaskSchema.nullable();

export const TaskProgressChunkSchema = z.object({
  taskId: z.string(),
  stepId: z.string().optional(),
  stepName: z.string().optional(),
  type: z.enum(['text-delta', 'reasoning', 'tool-call', 'tool-result', 'step-start', 'step-done', 'quality-gate-result', 'error']),
  text: z.string().optional(),
  toolName: z.string().optional(),
  args: z.any().optional(),
  result: z.any().optional(),
  passed: z.boolean().optional(),
  feedback: z.string().optional(),
  attempt: z.number().optional(),
  maxRetries: z.number().optional(),
  returnToStepId: z.string().optional(),
});

export const SubscriptionTaskProgressInput = z.string().uuid();
export const SubscriptionTaskProgressOutput = TaskProgressChunkSchema;
