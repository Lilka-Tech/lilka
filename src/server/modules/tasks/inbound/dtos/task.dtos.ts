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
    status: TaskStatusEnum,
    createdAt: z.coerce.date(),
    targetStepId: z.string().nullable().optional(),
    dependsOnTaskId: z.string().nullable().optional(),
    promptTokens: z.number().optional(),
    completionTokens: z.number().optional(),
    totalTokens: z.number().optional(),
    totalCost: z.number().optional(),
  })
  .passthrough();

export type TaskDto = z.infer<typeof TaskSchema>;

export const MutationCreateTasksInput = z.array(CreateTaskSchema);
export const MutationCreateTasksOutput = z.array(TaskSchema);

export const MutationUpdateTaskInput = UpdateTaskSchema;
export const MutationUpdateTaskOutput = TaskSchema;

export const MutationDeleteTaskInput = z.string();
export const MutationDeleteTaskOutput = TaskSchema;

export const QueryTasksOutput = z.array(z.any());

export const QueryTaskByIdInput = z.string();
export const QueryTaskByIdOutput = z.any();

export const QueryTasksByAgencyInput = z.string();
export const QueryTasksByAgencyOutput = z.array(z.any());

export const QueryTasksByStatusInput = TaskStatusEnum;
export const QueryTasksByStatusOutput = z.array(z.any());

export const SubscriptionTasksUpdatedInput = z.string();
export const SubscriptionTasksUpdatedOutput = z.array(TaskSchema);
