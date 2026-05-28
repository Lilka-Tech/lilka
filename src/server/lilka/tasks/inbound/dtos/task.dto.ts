import { z } from 'zod';
import { ConversationMessageType } from '@/server/shared/enums/conversations/conversation-message-type.enum';
import { TaskStatus } from '@/server/shared/enums/workflows/task-status.enum';
import { TaskType } from '@/server/shared/enums/workflows/task-type.enum';

export namespace TaskDto {
  export const TaskTypeEnum = z.nativeEnum(TaskType);
  export const TaskStatusEnum = z.nativeEnum(TaskStatus);
  export const StepExecutionValidation = z.object({
    status: z.enum(['pending', 'approved', 'changes_requested']).default('pending'),
    feedback: z.string().optional(),
    updatedAt: z.string().optional(),
  });
  export const StepExecutionRecord = z.object({
    stepId: z.string(),
    stepName: z.string(),
    parentStepId: z.string().nullable().optional(),
    agentId: z.string().nullable().optional(),
    agentName: z.string().nullable().optional(),
    agentVersionId: z.string().nullable().optional(),
    agentVersionLabel: z.string().nullable().optional(),
    input: z.string(),
    output: z.string().nullable().optional(),
    status: z.enum(['running', 'completed', 'failed', 'skipped']),
    attempt: z.number().optional(),
    startedAt: z.string().optional(),
    completedAt: z.string().optional(),
    validation: StepExecutionValidation.optional(),
  });
  export const AgentVersionSnapshot = z.object({
    stepId: z.string(),
    agentId: z.string().nullable(),
    agentName: z.string().nullable(),
    agentVersionId: z.string().nullable().optional(),
    agentVersionLabel: z.string().nullable().optional(),
  });
  export const AgencyVersionRecord = z.object({
    id: z.string(),
    versionLabel: z.string(),
    isCurrent: z.boolean(),
  });
  export const CreateInput = z.object({
    type: TaskTypeEnum,
    input: z.string().optional(),
    agencyId: z.uuid().optional(),
    stepId: z.uuid().optional(),
    commandId: z.uuid().optional(),
    targetStepId: z.uuid().optional(),
    dependsOnTaskId: z.uuid().optional(),
    autoStart: z.boolean().optional(),
  });
  export const UpdateInput = z.object({
    id: z.uuid(),
    input: z.string().optional(),
    output: z.string().nullable().optional(),
    targetStepId: z.uuid().optional(),
    dependsOnTaskId: z.uuid().optional(),
    status: TaskStatusEnum.optional(),
    stepExecutions: z.array(StepExecutionRecord).optional(),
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
  export const MutationDeleteTaskInput = z.object({ id: z.uuid() });
  export const MutationRetryTaskInput = z.object({ id: z.uuid() });
  export const MutationStartTaskInput = z.object({ id: z.uuid() });
  export const QueryTaskByIdInput = z.object({ id: z.uuid() });
  export const QueryTasksByAgencyInput = z.object({ agencyId: z.uuid() });
  export const QueryTasksByStatusInput = z.object({ status: TaskStatusEnum });
  export const MutationCancelTaskInput = z.object({ id: z.uuid() });
  export const SubscriptionTaskProgressInput = z.object({ taskId: z.uuid() });
  export const QueryAgentUsageInput = z.object({
    agentId: z.uuid(),
    days: z.number().int().positive().max(90).default(7),
  });
  export const QueryAgentUsageOutput = z.object({
    executions: z.number(),
    tokensTotal: z.number(),
    costUsdTotal: z.number(),
    durationMsAvg: z.number().nullable(),
  });
  export const TaskProgressChunk = z.object({
    taskId: z.string(),
    stepId: z.string().optional(),
    stepName: z.string().optional(),
    agentName: z.string().optional(),
    type: z.nativeEnum(ConversationMessageType),
    error: z.string().optional(),
    passed: z.boolean().optional(),
    feedback: z.string().optional(),
    attempt: z.number().optional(),
    maxRetries: z.number().optional(),
    returnToStepId: z.string().optional(),
  });
}

export type CreateTaskInput = z.infer<typeof TaskDto.CreateInput>;
export type UpdateTaskInput = z.infer<typeof TaskDto.UpdateInput>;
export type QueryTasksInput = z.infer<typeof TaskDto.QueryTasksInput>;

export const CreateTaskSchema = TaskDto.CreateInput;
export const UpdateTaskSchema = TaskDto.UpdateInput;
export const TaskTypeEnum = TaskDto.TaskTypeEnum;
export const TaskStatusEnum = TaskDto.TaskStatusEnum;
export const MutationCreateTaskInput = TaskDto.MutationCreateTaskInput;
export const MutationCreateTasksInput = TaskDto.MutationCreateTasksInput;
export const MutationUpdateTaskInput = TaskDto.MutationUpdateTaskInput;
export const MutationDeleteTaskInput = TaskDto.MutationDeleteTaskInput;
export const MutationRetryTaskInput = TaskDto.MutationRetryTaskInput;
export const MutationCancelTaskInput = TaskDto.MutationCancelTaskInput;
export const MutationStartTaskInput = TaskDto.MutationStartTaskInput;
export const QueryTaskByIdInput = TaskDto.QueryTaskByIdInput;
export const QueryTasksByAgencyInput = TaskDto.QueryTasksByAgencyInput;
export const QueryTasksByStatusInput = TaskDto.QueryTasksByStatusInput;
export const SubscriptionTaskProgressInput = TaskDto.SubscriptionTaskProgressInput;
export const QueryTasksInput = TaskDto.QueryTasksInput;
export const QueryAgentUsageInput = TaskDto.QueryAgentUsageInput;
export const QueryAgentUsageOutput = TaskDto.QueryAgentUsageOutput;
export const TaskProgressChunkSchema = TaskDto.TaskProgressChunk;
