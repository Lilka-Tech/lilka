import { z } from 'zod';

export namespace TaskDto {
  export const TaskTypeEnum = z.enum(['raw', 'agency', 'step', 'command', 'subagent']);
  export const TaskStatusEnum = z.enum(['pending', 'running', 'completed', 'failed']);

  export const CreateInput = z.object({
    type: TaskTypeEnum,
    input: z.string().optional(),
    agencyId: z.uuid().optional(),
    stepId: z.uuid().optional(),
    commandId: z.uuid().optional(),
    targetStepId: z.uuid().optional(),
    dependsOnTaskId: z.uuid().optional(),
  });

  export const UpdateInput = z.object({
    id: z.uuid(),
    input: z.string().optional(),
    output: z.string().nullable().optional(),
    targetStepId: z.uuid().optional(),
    dependsOnTaskId: z.uuid().optional(),
    status: TaskStatusEnum.optional(),
  });

  export const QueryTasksInput = z
    .object({
      type: TaskTypeEnum.optional(),
      status: TaskStatusEnum.optional(),
      agencyId: z.uuid().optional(),
      take: z.number().optional(),
      offset: z.number().optional(),
    })
    .optional();

  export const MutationCreateTaskInput = CreateInput;
  export const MutationCreateTasksInput = z.array(CreateInput);
  export const MutationUpdateTaskInput = UpdateInput;
  export const MutationDeleteTaskInput = z.string();
  export const MutationRetryTaskInput = z.uuid();
  export const QueryTaskByIdInput = z.string();
  export const QueryTasksByAgencyInput = z.string();
  export const QueryTasksByStatusInput = TaskStatusEnum;
  export const SubscriptionTasksUpdatedInput = z.string();
  export const SubscriptionTaskProgressInput = z.uuid();
}

export type CreateTaskInput = z.infer<typeof TaskDto.CreateInput>;
export type UpdateTaskInput = z.infer<typeof TaskDto.UpdateInput>;
export type QueryTasksInput = z.infer<typeof TaskDto.QueryTasksInput>;

// tRPC re-exports: expose namespace members as top-level consts
export const CreateTaskSchema = TaskDto.CreateInput;
export const UpdateTaskSchema = TaskDto.UpdateInput;
export const TaskTypeEnum = TaskDto.TaskTypeEnum;
export const TaskStatusEnum = TaskDto.TaskStatusEnum;
export const MutationCreateTaskInput = TaskDto.MutationCreateTaskInput;
export const MutationCreateTasksInput = TaskDto.MutationCreateTasksInput;
export const MutationUpdateTaskInput = TaskDto.MutationUpdateTaskInput;
export const MutationDeleteTaskInput = TaskDto.MutationDeleteTaskInput;
export const MutationRetryTaskInput = TaskDto.MutationRetryTaskInput;
export const QueryTaskByIdInput = TaskDto.QueryTaskByIdInput;
export const QueryTasksByAgencyInput = TaskDto.QueryTasksByAgencyInput;
export const QueryTasksByStatusInput = TaskDto.QueryTasksByStatusInput;
export const SubscriptionTasksUpdatedInput = TaskDto.SubscriptionTasksUpdatedInput;
export const SubscriptionTaskProgressInput = TaskDto.SubscriptionTaskProgressInput;
export const QueryTasksInput = TaskDto.QueryTasksInput;

// Backward-compat output re-exports (response schemas) for generated tRPC clients.
import { TaskResponseDto } from '../../inbound/response-dtos/task.response-dto';
export const MutationCreateTaskOutput = TaskResponseDto.MutationCreateTaskOutput;
export const MutationCreateTasksOutput = TaskResponseDto.MutationCreateTasksOutput;
export const MutationUpdateTaskOutput = TaskResponseDto.MutationUpdateTaskOutput;
export const MutationDeleteTaskOutput = TaskResponseDto.MutationDeleteTaskOutput;
export const MutationRetryTaskOutput = TaskResponseDto.MutationRetryTaskOutput;
export const QueryTasksOutput = TaskResponseDto.QueryTasksOutput;
export const QueryTaskByIdOutput = TaskResponseDto.QueryTaskByIdOutput;
export const QueryTasksByAgencyOutput = TaskResponseDto.QueryTasksByAgencyOutput;
export const QueryTasksByStatusOutput = TaskResponseDto.QueryTasksByStatusOutput;
export const SubscriptionTasksUpdatedOutput = TaskResponseDto.SubscriptionTasksUpdatedOutput;
export const SubscriptionTaskProgressOutput = TaskResponseDto.SubscriptionTaskProgressOutput;
export const TaskSchema = TaskResponseDto.TaskResponse;
export const TaskProgressChunkSchema = TaskResponseDto.TaskProgressResponse;

// Backward-compat type re-exports for client consumers.
export type { TaskResponse as TaskDto } from '../../inbound/response-dtos/task.response-dto';
export type { TaskProgressResponse as TaskProgressChunk } from '../../inbound/response-dtos/task.response-dto';
