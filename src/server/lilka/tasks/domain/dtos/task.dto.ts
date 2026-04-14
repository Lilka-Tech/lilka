import { z } from 'zod';

export class TaskDtoHelper {
  static TaskTypeEnum = z.enum(['raw', 'agency', 'step', 'command', 'subagent']);
  static TaskStatusEnum = z.enum(['pending', 'running', 'completed', 'failed']);

  static CreateTaskSchema = z.object({
    type: TaskDtoHelper.TaskTypeEnum,
    input: z.string().optional(),
    agencyId: z.uuid().optional(),
    stepId: z.uuid().optional(),
    commandId: z.uuid().optional(),
    targetStepId: z.uuid().optional(),
    dependsOnTaskId: z.uuid().optional(),
  });

  static UpdateTaskSchema = z.object({
    id: z.uuid(),
    input: z.string().optional(),
    output: z.string().nullable().optional(),
    targetStepId: z.uuid().optional(),
    dependsOnTaskId: z.uuid().optional(),
    status: TaskDtoHelper.TaskStatusEnum.optional(),
  });

  static TaskSchema = z.object({
    id: z.string(),
    type: TaskDtoHelper.TaskTypeEnum,
    status: TaskDtoHelper.TaskStatusEnum,
    input: z.string().nullable(),
    output: z.string().nullable().optional(),
    agencyId: z.string().nullable().optional(),
    stepId: z.string().nullable().optional(),
    commandId: z.string().nullable().optional(),
    targetStepId: z.string().nullable().optional(),
    dependsOnTaskId: z.string().nullable().optional(),
    completedStepIds: z.array(z.string()).nullish(),
    createdAt: z.coerce.date(),
    updatedAt: z.coerce.date().optional(),
  });

  static QueryTasksInput = z
    .object({
      type: TaskDtoHelper.TaskTypeEnum.optional(),
      status: TaskDtoHelper.TaskStatusEnum.optional(),
      agencyId: z.uuid().optional(),
      take: z.number().optional(),
      offset: z.number().optional(),
    })
    .optional();

  static MutationCreateTaskInput = TaskDtoHelper.CreateTaskSchema;
  static MutationCreateTaskOutput = TaskDtoHelper.TaskSchema.nullable();

  static MutationCreateTasksInput = z.array(TaskDtoHelper.CreateTaskSchema);
  static MutationCreateTasksOutput = z.array(TaskDtoHelper.TaskSchema);

  static MutationUpdateTaskInput = TaskDtoHelper.UpdateTaskSchema;
  static MutationUpdateTaskOutput = TaskDtoHelper.TaskSchema;

  static MutationDeleteTaskInput = z.string();
  static MutationDeleteTaskOutput = z.any();

  static QueryTasksOutput = z.array(TaskDtoHelper.TaskSchema);

  static QueryTaskByIdInput = z.string();
  static QueryTaskByIdOutput = TaskDtoHelper.TaskSchema.nullable();

  static QueryTasksByAgencyInput = z.string();
  static QueryTasksByAgencyOutput = z.array(TaskDtoHelper.TaskSchema);

  static QueryTasksByStatusInput = TaskDtoHelper.TaskStatusEnum;
  static QueryTasksByStatusOutput = z.array(TaskDtoHelper.TaskSchema);

  static SubscriptionTasksUpdatedInput = z.string();
  static SubscriptionTasksUpdatedOutput = TaskDtoHelper.TaskSchema;

  static MutationRetryTaskInput = z.uuid();
  static MutationRetryTaskOutput = TaskDtoHelper.TaskSchema.nullable();

  static TaskProgressChunkSchema = z.object({
    taskId: z.string(),
    stepId: z.string().optional(),
    stepName: z.string().optional(),
    type: z.enum([
      'text-delta',
      'reasoning',
      'tool-call',
      'tool-result',
      'step-start',
      'step-done',
      'quality-gate-result',
      'error',
    ]),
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

  static SubscriptionTaskProgressInput = z.uuid();
  static SubscriptionTaskProgressOutput = TaskDtoHelper.TaskProgressChunkSchema;
}

export type CreateTaskInput = z.infer<typeof TaskDtoHelper.CreateTaskSchema>;
export type UpdateTaskInput = z.infer<typeof TaskDtoHelper.UpdateTaskSchema>;
export type TaskDto = z.infer<typeof TaskDtoHelper.TaskSchema>;
export type QueryTasksInput = z.infer<typeof TaskDtoHelper.QueryTasksInput>;
export type TaskProgressChunk = z.infer<typeof TaskDtoHelper.TaskProgressChunkSchema>;


// tRPC re-exports: expose Helper members as top-level consts
export const CreateTaskSchema = TaskDtoHelper.CreateTaskSchema;
export const MutationCreateTaskInput = TaskDtoHelper.MutationCreateTaskInput;
export const MutationCreateTaskOutput = TaskDtoHelper.MutationCreateTaskOutput;
export const MutationCreateTasksInput = TaskDtoHelper.MutationCreateTasksInput;
export const MutationCreateTasksOutput = TaskDtoHelper.MutationCreateTasksOutput;
export const MutationDeleteTaskInput = TaskDtoHelper.MutationDeleteTaskInput;
export const MutationDeleteTaskOutput = TaskDtoHelper.MutationDeleteTaskOutput;
export const MutationRetryTaskInput = TaskDtoHelper.MutationRetryTaskInput;
export const MutationRetryTaskOutput = TaskDtoHelper.MutationRetryTaskOutput;
export const MutationUpdateTaskInput = TaskDtoHelper.MutationUpdateTaskInput;
export const MutationUpdateTaskOutput = TaskDtoHelper.MutationUpdateTaskOutput;
export const QueryTaskByIdInput = TaskDtoHelper.QueryTaskByIdInput;
export const QueryTaskByIdOutput = TaskDtoHelper.QueryTaskByIdOutput;
export const QueryTasksByAgencyInput = TaskDtoHelper.QueryTasksByAgencyInput;
export const QueryTasksByAgencyOutput = TaskDtoHelper.QueryTasksByAgencyOutput;
export const QueryTasksByStatusInput = TaskDtoHelper.QueryTasksByStatusInput;
export const QueryTasksByStatusOutput = TaskDtoHelper.QueryTasksByStatusOutput;
export const QueryTasksInput = TaskDtoHelper.QueryTasksInput;
export const QueryTasksOutput = TaskDtoHelper.QueryTasksOutput;
export const SubscriptionTaskProgressInput = TaskDtoHelper.SubscriptionTaskProgressInput;
export const SubscriptionTaskProgressOutput = TaskDtoHelper.SubscriptionTaskProgressOutput;
export const SubscriptionTasksUpdatedInput = TaskDtoHelper.SubscriptionTasksUpdatedInput;
export const SubscriptionTasksUpdatedOutput = TaskDtoHelper.SubscriptionTasksUpdatedOutput;
export const TaskProgressChunkSchema = TaskDtoHelper.TaskProgressChunkSchema;
export const TaskSchema = TaskDtoHelper.TaskSchema;
export const TaskStatusEnum = TaskDtoHelper.TaskStatusEnum;
export const TaskTypeEnum = TaskDtoHelper.TaskTypeEnum;
export const UpdateTaskSchema = TaskDtoHelper.UpdateTaskSchema;
