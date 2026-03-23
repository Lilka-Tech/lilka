import { z } from 'zod';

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
  status: z.enum(['pending', 'running', 'completed', 'failed']).optional(),
});

export type CreateTaskInput = z.infer<typeof CreateTaskSchema>;
export type UpdateTaskInput = z.infer<typeof UpdateTaskSchema>;

export const TaskSchema = CreateTaskSchema.extend({
  id: z.uuid(),
  status: z.enum(['pending', 'running', 'completed', 'failed']),
  createdAt: z.date(),
}).loose();

export type TaskDto = z.infer<typeof TaskSchema>;

export const MutationCreateTasksInput = z.array(CreateTaskSchema);
export const MutationCreateTasksOutput = z.array(TaskSchema);

export const MutationUpdateTaskInput = UpdateTaskSchema;
export const MutationUpdateTaskOutput = TaskSchema;

export const MutationDeleteTaskInput = z.string();
export const MutationDeleteTaskOutput = TaskSchema;

export const QueryTasksOutput = TaskSchema;

export const QueryTaskByIdInput = z.string();
export const QueryTaskByIdOutput = TaskSchema;

export const QueryTasksByAgencyInput = z.string();
export const QueryTasksByAgencyOutput = TaskSchema;

export const QueryTasksByStatusInput = z.enum(['pending', 'running', 'completed', 'failed']);
export const QueryTasksByStatusOutput = TaskSchema;

export const SubscriptionTasksUpdatedInput = z.string();
export const SubscriptionTasksUpdatedOutput = TaskSchema;
