import { z } from 'zod';
import { TaskDto } from '../../domain/dtos/task.dto';

export namespace TaskResponseDto {
  export const TaskResponse = z.object({
    id: z.string(),
    type: TaskDto.TaskTypeEnum,
    status: TaskDto.TaskStatusEnum,
    input: z.string().nullable(),
    output: z.string().nullable().optional(),
    agencyId: z.string().nullable().optional(),
    stepId: z.string().nullable().optional(),
    commandId: z.string().nullable().optional(),
    agentId: z.string().nullable().optional(),
    targetStepId: z.string().nullable().optional(),
    dependsOnTaskId: z.string().nullable().optional(),
    completedStepIds: z.array(z.string()).nullish(),
    stepExecutions: z.array(TaskDto.StepExecutionRecord).nullish(),
    agencyVersionId: z.string().nullable().optional(),
    agencyVersionLabel: z.string().nullable().optional(),
    agentVersions: z.array(TaskDto.AgentVersionSnapshot).nullish(),
    tokensIn: z.number().nullable().optional(),
    tokensOut: z.number().nullable().optional(),
    costUsd: z.number().nullable().optional(),
    durationMs: z.number().nullable().optional(),
    createdAt: z.coerce.date(),
    updatedAt: z.coerce.date().optional(),
  });

  export const TaskListResponse = z.array(TaskResponse);

  export const TaskProgressResponse = z.object({
    taskId: z.string(),
    stepId: z.string().optional(),
    stepName: z.string().optional(),
    type: z.enum(['text-delta', 'reasoning', 'tool-call', 'tool-result', 'step-start', 'step-done', 'quality-gate-result', 'error', 'done']),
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

  export const MutationCreateTaskOutput = TaskResponse.nullable();
  export const MutationCreateTasksOutput = TaskListResponse;
  export const MutationUpdateTaskOutput = TaskResponse;
  export const MutationDeleteTaskOutput = z.any();
  export const MutationRetryTaskOutput = TaskResponse.nullable();
  export const MutationCancelTaskOutput = TaskResponse.nullable();
  export const QueryTasksOutput = TaskListResponse;
  export const QueryTaskByIdOutput = TaskResponse.nullable();
  export const QueryTasksByAgencyOutput = TaskListResponse;
  export const QueryTasksByStatusOutput = TaskListResponse;
  export const SubscriptionTasksUpdatedOutput = TaskResponse;
  export const SubscriptionTaskProgressOutput = TaskProgressResponse;
}

export type TaskResponse = z.infer<typeof TaskResponseDto.TaskResponse>;
export type TaskProgressResponse = z.infer<typeof TaskResponseDto.TaskProgressResponse>;
