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

export const MutationCreateTasks = {
  input: z.array(CreateTaskSchema),
  output: z.array(TaskSchema),
};

export const MutationUpdateTask = {
  input: UpdateTaskSchema,
  output: TaskSchema,
};

export const MutationDeleteTask = {
  input: z.string(),
  output: TaskSchema,
};

export const QueryTasks = {
  output: TaskSchema,
};

export const QueryTaskById = {
  input: z.string(),
  output: TaskSchema,
};

export const QueryTasksByAgency = {
  input: z.string(),
  output: TaskSchema,
};

export const QueryTasksByStatus = {
  input: z.enum(['pending', 'running', 'completed', 'failed']),
  output: TaskSchema,
};

export const SubscriptionTasksUpdated = {
  input: z.string(),
  output: TaskSchema,
};
