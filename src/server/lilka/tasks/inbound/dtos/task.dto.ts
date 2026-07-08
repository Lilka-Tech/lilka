import { z } from 'zod';
import { TaskStatus } from '@/server/shared/enums/workflows/task-status.enum';
import { TaskType } from '@/server/shared/enums/workflows/task-type.enum';
import { TaskExecutionEventSchema, TaskExecutionMessageSchema } from '../../domain/dtos/task-execution.dto';

export namespace TaskDto {
  export const TaskTypeEnum = z.enum(TaskType);
  export const TaskStatusEnum = z.enum(TaskStatus);
  export const StepExecutionValidation = z
    .object({
      status: z.enum(['pending', 'approved', 'changes_requested']).default('pending'),
      feedback: z.string().optional(),
      updatedAt: z.string().optional(),
    })
    .strict();
  export const StepExecutionRecord = z
    .object({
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
    })
    .strict();
  export const AgentVersionSnapshot = z
    .object({
      stepId: z.string(),
      agentId: z.string().nullable(),
      agentName: z.string().nullable(),
      agentVersionId: z.string().nullable().optional(),
      agentVersionLabel: z.string().nullable().optional(),
    })
    .strict();
  export const AgencyVersionRecord = z
    .object({
      id: z.string(),
      versionLabel: z.string(),
      isCurrent: z.boolean(),
    })
    .strict();
  export const WorkspaceContext = z
    .object({
      currentPath: z.string().optional(),
    })
    .strict();
  export const WorktreeCompletionActionEnum = z.enum(['none', 'merge_local', 'open_pr']);
  export const CreateInput = z.object({
    type: TaskTypeEnum,
    input: z.string().optional(),
    attachments: z
      .array(
        z.object({
          path: z.string(),
          mimeType: z.string().optional(),
        }),
      )
      .optional(),
    agencyId: z.uuid().optional(),
    agentId: z.uuid().optional(),
    stepId: z.uuid().optional(),
    commandId: z.uuid().optional(),
    targetStepId: z.uuid().optional(),
    startStepId: z.uuid().optional(),
    dependsOnTaskId: z.uuid().optional(),
    context: WorkspaceContext.optional(),
    autoStart: z.boolean().optional(),
    useWorktree: z.boolean().optional(),
    worktreeBaseBranch: z.string().nullable().optional(),
    worktreeCompletionAction: WorktreeCompletionActionEnum.optional(),
    prAgentId: z.uuid().nullable().optional(),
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
  export const QueryTaskExecutionTimelineInput = z.object({ taskId: z.uuid() });
  export const SubscriptionTaskExecutionEventsInput = z.object({
    taskId: z.uuid(),
    fromSequence: z.number().int().nonnegative().optional(),
  });
  export const QueryAgentUsageInput = z.object({
    agentId: z.uuid(),
    days: z.number().int().positive().max(90).default(7),
  });
  export const QueryAgentUsageOutput = z
    .object({
      executions: z.number(),
      tokensTotal: z.number(),
      costUsdTotal: z.number(),
      durationMsAvg: z.number().nullable(),
    })
    .strict();
  export const QueryAnalyticsDashboardInput = z.object({
    days: z.number().int().min(1).max(90).default(7),
  });
  export const AgentAnalyticsEntrySchema = z.object({
    agentId: z.string(),
    agentName: z.string(),
    executions: z.number(),
    completedCount: z.number(),
    failedCount: z.number(),
    tokensTotal: z.number(),
    avgDurationMs: z.number(),
  });
  export const QueryAnalyticsDashboardOutput = z.object({
    period: z.object({ days: z.number(), since: z.string() }),
    global: z.object({ totalExecutions: z.number(), totalTokens: z.number(), avgDurationMs: z.number(), successRate: z.number() }),
    agents: z.array(AgentAnalyticsEntrySchema),
  });
  export const TaskResponse = z
    .object({
      id: z.string(),
      type: TaskTypeEnum,
      status: TaskStatusEnum,
      input: z.string().nullable(),
      attachments: z
        .array(z.object({ path: z.string(), mimeType: z.string().optional() }))
        .nullable()
        .optional(),
      output: z.string().nullable().optional(),
      agencyId: z.string().nullable().optional(),
      stepId: z.string().nullable().optional(),
      commandId: z.string().nullable().optional(),
      agentId: z.string().nullable().optional(),
      targetStepId: z.string().nullable().optional(),
      startStepId: z.string().nullable().optional(),
      dependsOnTaskId: z.string().nullable().optional(),
      completedStepIds: z.string().array().nullish(),
      stepExecutions: StepExecutionRecord.array().nullish(),
      agencyVersionId: z.string().nullable().optional(),
      agencyVersionLabel: z.string().nullable().optional(),
      agentVersions: AgentVersionSnapshot.array().nullish(),
      context: WorkspaceContext.nullish(),
      useWorktree: z.boolean().optional(),
      worktreeBaseBranch: z.string().nullable().optional(),
      worktreeCompletionAction: WorktreeCompletionActionEnum.optional(),
      worktreeBranch: z.string().nullable().optional(),
      worktreePath: z.string().nullable().optional(),
      prAgentId: z.string().nullable().optional(),
      tokensIn: z.number().nullable().optional(),
      tokensOut: z.number().nullable().optional(),
      costUsd: z.number().nullable().optional(),
      durationMs: z.number().nullable().optional(),
      createdAt: z.coerce.date(),
      updatedAt: z.coerce.date().optional(),
    })
    .strict();
  export const TaskExecutionTimeline = z
    .object({
      task: TaskResponse,
      messages: z.array(TaskExecutionMessageSchema),
      events: z.array(TaskExecutionEventSchema).default([]),
      isLive: z.boolean(),
    })
    .strict();
}

export type CreateTaskInput = z.infer<typeof TaskDto.CreateInput>;
export type UpdateTaskInput = z.infer<typeof TaskDto.UpdateInput>;
export type QueryTasksInput = z.infer<typeof TaskDto.QueryTasksInput>;

export const CreateTaskSchema = TaskDto.CreateInput;
export const UpdateTaskSchema = TaskDto.UpdateInput;
export const TaskTypeEnum = TaskDto.TaskTypeEnum;
export const TaskStatusEnum = TaskDto.TaskStatusEnum;
export const WorktreeCompletionActionEnum = TaskDto.WorktreeCompletionActionEnum;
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
export const QueryTaskExecutionTimelineInput = TaskDto.QueryTaskExecutionTimelineInput;
export const SubscriptionTaskExecutionEventsInput = TaskDto.SubscriptionTaskExecutionEventsInput;
export const QueryTasksInput = TaskDto.QueryTasksInput;
export const QueryAgentUsageInput = TaskDto.QueryAgentUsageInput;
export const QueryAgentUsageOutput = TaskDto.QueryAgentUsageOutput;
export const QueryAnalyticsDashboardInput = TaskDto.QueryAnalyticsDashboardInput;
export const QueryAnalyticsDashboardOutput = TaskDto.QueryAnalyticsDashboardOutput;
export const TaskResponseSchema = TaskDto.TaskResponse;
export const TaskListResponseSchema = TaskDto.TaskResponse.array();
export const TaskExecutionEventResponseSchema = TaskExecutionEventSchema;
export const TaskExecutionTimelineResponseSchema = TaskDto.TaskExecutionTimeline.nullable();
export const DeleteTaskResponseSchema = TaskResponseSchema.nullable();

export type TaskResponse = z.infer<typeof TaskResponseSchema>;
export type TaskExecutionTimelineResponse = z.infer<typeof TaskExecutionTimelineResponseSchema>;
