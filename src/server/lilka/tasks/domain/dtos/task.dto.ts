import { z } from 'zod';

export namespace TaskDto {
  export const TaskTypeEnum = z.enum(['raw', 'agency', 'step', 'command', 'subagent']);
  export const TaskStatusEnum = z.enum(['pending', 'running', 'completed', 'failed', 'cancelled']);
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
  export const QueryTasksByStatusInput = z.object({
    status: TaskStatusEnum,
  });
  export const MutationCancelTaskInput = z.object({ id: z.uuid() });
  export const SubscriptionTaskProgressInput = z.object({ taskId: z.uuid() });
  export const SubscriptionTasksUpdatedInput = z.object({
    agencyId: z.uuid(),
    taskIds: z.array(z.uuid()).optional(),
  });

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
}

export type CreateTaskInput = z.infer<typeof TaskDto.CreateInput>;
export type UpdateTaskInput = z.infer<typeof TaskDto.UpdateInput>;
export type QueryTasksInput = z.infer<typeof TaskDto.QueryTasksInput>;
export type TaskType = z.infer<typeof TaskDto.TaskTypeEnum>;
export type TaskStatus = z.infer<typeof TaskDto.TaskStatusEnum>;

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
export const SubscriptionTasksUpdatedInput = TaskDto.SubscriptionTasksUpdatedInput;
export const SubscriptionTaskProgressInput = TaskDto.SubscriptionTaskProgressInput;
export const QueryTasksInput = TaskDto.QueryTasksInput;
export const QueryAgentUsageInput = TaskDto.QueryAgentUsageInput;
export const QueryAgentUsageOutput = TaskDto.QueryAgentUsageOutput;

export const TaskResponse = z.object({
  id: z.string(),
  type: TaskDto.TaskTypeEnum,
  status: TaskDto.TaskStatusEnum,
  input: z.string().nullable(),
  output: z.string().nullable().optional(),
  agencyId: z.string().nullable().optional(),
  stepId: z.string().nullable().optional(),
  commandId: z.string().nullable().optional(),
  targetStepId: z.string().nullable().optional(),
  dependsOnTaskId: z.string().nullable().optional(),
  completedStepIds: z.array(z.string()).nullish(),
  stepExecutions: z.array(TaskDto.StepExecutionRecord).nullish(),
  agencyVersionId: z.string().nullable().optional(),
  agencyVersionLabel: z.string().nullable().optional(),
  agentVersions: z.array(TaskDto.AgentVersionSnapshot).nullish(),
  createdAt: z.coerce.date(),
  updatedAt: z.coerce.date().optional(),
});

export const TaskListResponse = z.array(TaskResponse);

export const TaskProgressResponse = z.object({
  taskId: z.string(),
  stepId: z.string().optional(),
  stepName: z.string().optional(),
  agentName: z.string().optional(),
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
export const MutationStartTaskOutput = TaskResponse.nullable();
export const QueryTasksOutput = TaskListResponse;
export const QueryTaskByIdOutput = TaskResponse.nullable();
export const QueryTasksByAgencyOutput = TaskListResponse;
export const QueryTasksByStatusOutput = TaskListResponse;

export const MessageStreamInputSchema = z.object({
  taskId: z.string(),
  userPrompt: z.string(),
  agentId: z.string(),
  content: z.array(z.any()).optional(),
  context: z.object({ currentPath: z.string().optional() }).optional(),
});
export type MessageStreamInput = z.infer<typeof MessageStreamInputSchema> & { abortSignal?: AbortSignal };

// QueryTasksFilter: uses TaskEntity types imported locally in consumers
export type QueryTasksFilter = {
  type?: TaskType;
  status?: TaskStatus;
  agencyId?: string;
};

// TaskCreatePayload and TaskUpdatePayload use TaskEntity types
export type TaskCreatePayload = {
  type: TaskType;
  input?: string;
  agencyId?: string;
  stepId?: string;
  commandId?: string;
  targetStepId?: string;
  dependsOnTaskId?: string;
  userProfileId?: string;
  agentId?: string;
  autoStart?: boolean;
};

export type TaskUpdatePayload = {
  id: string;
  input?: string;
  output?: string | null;
  stepId?: string | null;
  targetStepId?: string;
  dependsOnTaskId?: string;
  completedStepIds?: string[];
  stepExecutions?: StepExecutionRecord[];
  agencyVersionId?: string | null;
  agencyVersionLabel?: string | null;
  agentVersions?: AgentVersionSnapshot[];
  status?: TaskStatus;
};

export const TaskProgressChunkSchema = z.object({
  taskId: z.string(),
  stepId: z.string().optional(),
  stepName: z.string().optional(),
  agentName: z.string().optional(),
  type: z.enum(['text-delta', 'reasoning', 'tool-call', 'tool-result', 'step-start', 'step-done', 'quality-gate-result', 'error', 'done']),
  text: z.string().optional(),
  toolName: z.string().optional(),
  args: z.unknown().optional(),
  result: z.unknown().optional(),
  passed: z.boolean().optional(),
  feedback: z.string().optional(),
  attempt: z.number().optional(),
  maxRetries: z.number().optional(),
  returnToStepId: z.string().optional(),
});
export type TaskProgressChunk = z.infer<typeof TaskProgressChunkSchema>;
export type StepExecutionValidation = z.infer<typeof TaskDto.StepExecutionValidation>;
export type StepExecutionRecord = z.infer<typeof TaskDto.StepExecutionRecord>;
export type AgentVersionSnapshot = z.infer<typeof TaskDto.AgentVersionSnapshot>;
export type AgencyVersionRecord = z.infer<typeof TaskDto.AgencyVersionRecord>;
