import { z } from 'zod';
import { WorkspaceRequestSchema, WorkspaceSelectionSchema } from '@/server/lilka/projects/worktrees/inbound/dtos/worktree.dto';
import { TASK_COMMENT_AUTHOR_TYPES } from '@/server/lilka/task-comments/domain/entities/task-comment.entity';
import { AGENCY_OUTCOME_LABELS } from '@/server/shared/constants/agency-final-step.constants';
import { STEP_KINDS } from '@/server/shared/constants/step-kind.constants';
import { TaskStatus } from '@/server/shared/enums/workflows/task-status.enum';
import { TaskType } from '@/server/shared/enums/workflows/task-type.enum';
import { TaskExecutionEventSchema, TaskExecutionMessageSchema } from '../../domain/dtos/task-execution.dto';
import { WorkspaceStrategy } from '../../domain/enums/workspace-strategy.enum';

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
      visitId: z.string().uuid().optional(),
      stepId: z.string(),
      stepName: z.string(),
      agencyId: z.string().nullable().optional(),
      invocationPath: z
        .array(
          z.object({
            agencyId: z.string(),
            agencyName: z.string(),
            wrapperStepId: z.string(),
            wrapperStepName: z.string(),
            wrapperVisitId: z.string(),
            wrapperAttempt: z.number().int().positive(),
          }),
        )
        .optional(),
      parentStepId: z.string().nullable().optional(),
      agentId: z.string().nullable().optional(),
      agentName: z.string().nullable().optional(),
      input: z.string(),
      output: z.string().nullable().optional(),
      status: z.enum(['running', 'waiting_human', 'completed', 'failed', 'skipped']),
      attempt: z.number().optional(),
      startedAt: z.string().optional(),
      completedAt: z.string().optional(),
      observations: z.string().nullable().optional(),
      artifacts: z.array(z.string()).nullable().optional(),
      verification: z.string().nullable().optional(),
      walkthrough: z.string().nullable().optional(),
      validation: StepExecutionValidation.optional(),
    })
    .strict();
  export const AgentIdentitySnapshot = z
    .object({
      stepId: z.string(),
      agentId: z.string().nullable(),
      agentName: z.string().nullable(),
    })
    .strict();
  export const WorkspaceContext = z
    .object({
      currentPath: z.string().optional(),
      originConversationId: z.string().optional(),
      originAgentId: z.string().optional(),
      originModelId: z.string().optional(),
      worktree: z
        .object({
          repoPath: z.string(),
          worktreePath: z.string(),
          branch: z.string(),
          baseBranch: z.string(),
          taskId: z.string(),
        })
        .optional(),
    })
    .strict();
  export const WorkspaceStrategyEnum = z.enum(WorkspaceStrategy);
  export const ExecutionVenueEnum = z.enum(['local', 'cloud']);
  export const PlatformAuthInput = z
    .object({
      accessToken: z.string().min(1),
      tenantId: z.uuid(),
    })
    .strict();
  export const CreateInput = z.object({
    type: TaskTypeEnum,
    title: z.string().nullable().optional(),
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
    projectId: z.uuid().optional(),
    agentId: z.uuid().optional(),
    stepId: z.uuid().optional(),
    commandId: z.uuid().optional(),
    targetStepId: z.uuid().optional(),
    startStepId: z.uuid().optional(),
    dependsOnTaskId: z.uuid().optional(),
    spawnedByTaskId: z.uuid().optional(),
    context: WorkspaceContext.omit({ originConversationId: true, originAgentId: true, originModelId: true }).optional(),
    autoStart: z.boolean().optional(),
    useWorktree: z.boolean().optional(),
    worktreeBaseBranch: z.string().nullable().optional(),
    prAgentId: z.uuid().nullable().optional(),
    workspaceStrategy: WorkspaceStrategyEnum.optional(),
    workspaceSelection: WorkspaceSelectionSchema.nullable().optional(),
    workspace: WorkspaceRequestSchema.optional(),
    executionVenue: ExecutionVenueEnum.optional(),
    platformAuth: PlatformAuthInput.optional(),
  });
  export const UpdateInput = z.object({
    id: z.uuid(),
    title: z.string().nullable().optional(),
    input: z.string().optional(),
    output: z.string().nullable().optional(),
    targetStepId: z.uuid().optional(),
    dependsOnTaskId: z.uuid().optional(),
    status: TaskStatusEnum.optional(),
    stepExecutions: z.array(StepExecutionRecord).optional(),
    archivedAt: z.never().optional(),
  });
  export const QueryTasksInput = z
    .object({
      type: TaskTypeEnum.optional(),
      status: TaskStatusEnum.optional(),
      agencyId: z.uuid().optional(),
      projectId: z.uuid().optional(),
      take: z.number().optional(),
      offset: z.number().optional(),
    })
    .optional();
  export const MutationCreateTaskInput = CreateInput;
  export const MutationCreateTasksInput = z.array(CreateInput);
  export const MutationUpdateTaskInput = UpdateInput;
  export const MutationDeleteTaskInput = z.object({ id: z.uuid() });
  export const MutationRetryTaskInput = z.object({ id: z.uuid() });
  export const MutationStartTaskInput = z.object({
    id: z.uuid(),
    executionVenue: ExecutionVenueEnum.optional(),
    platformAuth: PlatformAuthInput.optional(),
  });
  export const QueryTaskByIdInput = z.object({ id: z.uuid() });
  export const QueryTasksByAgencyInput = z.object({ agencyId: z.uuid(), limit: z.number().int().min(1).max(200).optional() });
  export const QueryTasksByStatusInput = z.object({ status: TaskStatusEnum });
  export const PendingHumanGateDestination = z
    .object({
      id: z.string(),
      name: z.string(),
      description: z.string().nullable().optional(),
      stepKind: z.enum(STEP_KINDS),
      agentName: z.string().nullable().optional(),
      isReturn: z.boolean(),
      isTerminal: z.boolean(),
    })
    .strict();
  export const PendingHumanGateHandoff = z
    .object({
      fromStepId: z.string().nullable().optional(),
      fromStationName: z.string().nullable().optional(),
      instruction: z.string(),
      observations: z.string().nullable().optional(),
      artifacts: z.array(z.string()).nullable().optional(),
      verification: z.string().nullable().optional(),
      rawInput: z.string(),
    })
    .strict();
  export const PendingHumanGateState = z
    .object({
      stepId: z.string(),
      stepName: z.string(),
      stepDescription: z.string().nullable().optional(),
      visitId: z.string(),
      attempt: z.number().int().positive(),
      agencyId: z.string(),
      invocationPath: z.array(
        z.object({
          agencyId: z.string(),
          agencyName: z.string(),
          wrapperStepId: z.string(),
          wrapperStepName: z.string(),
          wrapperVisitId: z.string(),
          wrapperAttempt: z.number().int().positive(),
        }),
      ),
      completionMode: z.enum(['handoff', 'parallel_branch', 'quality_gate', 'subagency_terminal', 'task_terminal']),
      allowedNextStepIds: z.array(z.string()),
      finalStepId: z.string().nullable(),
      failStepId: z.string().nullable(),
      destinations: z.array(PendingHumanGateDestination),
      receivedHandoff: PendingHumanGateHandoff,
      suggestedWalkthrough: z.string().nullable().optional(),
      pausedAt: z.string(),
    })
    .strict();
  export const MutationResolveHumanGateInput = z
    .object({
      taskId: z.uuid(),
      targetStepId: z.string().trim().min(1),
      instruction: z.string().trim().min(1).max(32_000),
      observations: z.string().max(16_000).nullable().optional(),
      artifacts: z.array(z.string().trim().min(1).max(2_000)).max(50).nullable().optional(),
      verification: z.string().max(16_000).nullable().optional(),
      walkthrough: z.string().max(32_000).nullable().optional(),
      label: z
        .union([z.enum(AGENCY_OUTCOME_LABELS), z.string().trim().min(1).max(64)])
        .nullable()
        .optional(),
      reviewerName: z.string().trim().min(1).max(120).nullable().optional(),
    })
    .strict();
  export const MutationCancelTaskInput = z.object({ id: z.uuid() });
  export const QueryTaskExecutionTimelineInput = z.object({ taskId: z.uuid(), presentationOnly: z.boolean().optional() });
  export const TaskCommentAuthorTypeEnum = z.enum(TASK_COMMENT_AUTHOR_TYPES);
  export const TaskCommentEvidence = z
    .object({
      kind: z.enum(['message', 'trace_event', 'tool_event', 'file', 'revision', 'comment']),
      ref: z.string().min(1).max(2_000),
      label: z.string().max(240).optional(),
    })
    .strict();
  export const TaskCommentResponse = z
    .object({
      id: z.string(),
      taskId: z.string(),
      workspaceSelection: WorkspaceSelectionSchema.nullable().optional(),
      stepId: z.string().nullable().optional(),
      attempt: z.number().int().positive().nullable().optional(),
      authorType: TaskCommentAuthorTypeEnum,
      authorId: z.string().nullable().optional(),
      authorName: z.string().nullable().optional(),
      body: z.string(),
      evidence: z.array(TaskCommentEvidence).nullable().optional(),
      executionScope: z
        .object({
          agencyId: z.string().nullable(),
          stepVisitId: z.string().nullable(),
          invocationPath: z.array(
            z.object({
              agencyId: z.string(),
              agencyName: z.string(),
              wrapperStepId: z.string(),
              wrapperStepName: z.string(),
              wrapperVisitId: z.string(),
              wrapperAttempt: z.number().int().positive(),
            }),
          ),
        })
        .nullable()
        .optional(),
      createdAt: z.coerce.date(),
    })
    .strict();
  export const QueryTaskCommentsInput = z.object({
    taskId: z.uuid(),
    stepId: z.uuid().optional(),
    attempt: z.number().int().positive().optional(),
    cursor: z.string().min(1).max(1_000).optional(),
    direction: z.enum(['forward', 'backward']).optional(),
    limit: z.number().int().min(1).max(100).default(30),
  });
  export const TaskCommentPageResponse = z
    .object({
      comments: z.array(TaskCommentResponse),
      nextCursor: z.string().nullable(),
    })
    .strict();
  export const MutationPostTaskCommentInput = z
    .object({
      taskId: z.uuid(),
      body: z.string().trim().min(1).max(8_000),
      evidence: z.array(TaskCommentEvidence).max(20).optional(),
    })
    .strict();
  export const SubscriptionTaskExecutionEventsInput = z.object({
    taskId: z.uuid(),
    fromSequence: z.number().int().nonnegative().optional(),
  });
  export const SubscriptionAgencyTaskExecutionEventsInput = z.object({
    agencyId: z.uuid(),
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
      costUsdTotal: z.number().nullable(),
      localExecutions: z.number(),
      pricedExecutions: z.number(),
      unpricedExecutions: z.number(),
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
      title: z.string().nullable().optional(),
      executionVenue: ExecutionVenueEnum.nullable().optional(),
      input: z.string().nullable(),
      attachments: z
        .array(z.object({ path: z.string(), mimeType: z.string().optional() }))
        .nullable()
        .optional(),
      output: z.string().nullable().optional(),
      agencyId: z.string().nullable().optional(),
      projectId: z.string().nullable().optional(),
      debugTraceId: z.string().nullable().optional(),
      collaborationProtocolVersion: z.number().int().nullable().optional(),
      stepId: z.string().nullable().optional(),
      commandId: z.string().nullable().optional(),
      agentId: z.string().nullable().optional(),
      targetStepId: z.string().nullable().optional(),
      startStepId: z.string().nullable().optional(),
      dependsOnTaskId: z.string().nullable().optional(),
      spawnedByTaskId: z.string().nullable().optional(),
      completedStepIds: z.string().array().nullish(),
      stepExecutions: StepExecutionRecord.array().nullish(),
      agentVersions: AgentIdentitySnapshot.array().nullish(),
      context: WorkspaceContext.nullish(),
      useWorktree: z.boolean().optional(),
      worktreeBaseBranch: z.string().nullable().optional(),
      worktreeBranch: z.string().nullable().optional(),
      worktreePath: z.string().nullable().optional(),
      worktreeHeadSha: z.string().nullable().optional(),
      workspaceStrategy: WorkspaceStrategyEnum.nullable().optional(),
      workspaceBaseSha: z.string().nullable().optional(),
      workspaceExecutionSnapshot: z
        .object({
          version: z.literal(1),
          members: z.array(z.object({ repositoryPath: z.string(), worktreePath: z.string(), branch: z.string(), baseSha: z.string(), headSha: z.string() })),
        })
        .nullable()
        .optional(),
      taskRevisionId: z.string().nullable().optional(),
      terminalOutcome: z
        .object({
          status: z.enum(['completed', 'failed', 'cancelled']),
          summary: z.string().nullable(),
          walkthrough: z.string().nullable().optional(),
          validation: z.string().nullable().optional(),
          revisionId: z.string().nullable().optional(),
          failureCode: z.string().nullable().optional(),
          failureMessage: z.string().nullable().optional(),
          evidence: z.array(z.object({ kind: z.string(), ref: z.string(), label: z.string().optional() }).strict()).optional(),
          reason: z.string().nullable().optional(),
          executionAttemptId: z.string().nullable().optional(),
        })
        .strict()
        .nullable()
        .optional(),
      pendingHumanGate: PendingHumanGateState.nullable().optional(),
      worktreePersistedAt: z.coerce.date().nullable().optional(),
      prAgentId: z.string().nullable().optional(),
      tokensIn: z.number().nullable().optional(),
      tokensOut: z.number().nullable().optional(),
      costUsd: z.number().nullable().optional(),
      costStatus: z.enum(['local', 'calculated', 'unavailable']).nullable().optional(),
      durationMs: z.number().nullable().optional(),
      archivedAt: z.coerce.date().nullable().optional(),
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
export const MutationCreateTaskInput = TaskDto.MutationCreateTaskInput;
export const MutationCreateTasksInput = TaskDto.MutationCreateTasksInput;
export const MutationUpdateTaskInput = TaskDto.MutationUpdateTaskInput;
export const MutationDeleteTaskInput = TaskDto.MutationDeleteTaskInput;
export const MutationRetryTaskInput = TaskDto.MutationRetryTaskInput;
export const MutationCancelTaskInput = TaskDto.MutationCancelTaskInput;
export const MutationResolveHumanGateInput = TaskDto.MutationResolveHumanGateInput;
export type ResolveHumanGateMutationInput = z.infer<typeof TaskDto.MutationResolveHumanGateInput>;
export type PendingHumanGateResponse = z.infer<typeof TaskDto.PendingHumanGateState>;
export const MutationStartTaskInput = TaskDto.MutationStartTaskInput;
export const QueryTaskByIdInput = TaskDto.QueryTaskByIdInput;
export const QueryTasksByAgencyInput = TaskDto.QueryTasksByAgencyInput;
export const QueryTasksByStatusInput = TaskDto.QueryTasksByStatusInput;
export const QueryTaskExecutionTimelineInput = TaskDto.QueryTaskExecutionTimelineInput;
export const QueryTaskCommentsInput = TaskDto.QueryTaskCommentsInput;
export const TaskCommentPageResponseSchema = TaskDto.TaskCommentPageResponse;
export const MutationPostTaskCommentInput = TaskDto.MutationPostTaskCommentInput;
export const TaskCommentResponseSchema = TaskDto.TaskCommentResponse;
export const SubscriptionTaskExecutionEventsInput = TaskDto.SubscriptionTaskExecutionEventsInput;
export const SubscriptionAgencyTaskExecutionEventsInput = TaskDto.SubscriptionAgencyTaskExecutionEventsInput;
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

export const TaskMetadataResponseSchema = TaskResponseSchema.extend({
  presentation: z.object({ detailAvailable: z.literal(true), originalBytes: z.number().nonnegative(), taskId: z.string() }),
});
export const TaskMetadataListResponseSchema = z.array(TaskMetadataResponseSchema);

export const QueryTaskFieldRangeInputSchema = z.object({
  id: z.uuid(),
  field: z.enum(['input', 'output', 'stepExecutions', 'terminalOutcome']),
  offset: z.number().int().nonnegative().optional(),
  limitBytes: z.number().int().min(4).max(16384).optional(),
});
export const TaskFieldRangeSchema = z.object({
  field: z.string(),
  offset: z.number().int().nonnegative(),
  nextOffset: z.number().int().nonnegative().nullable(),
  totalCharacters: z.number().int().nonnegative(),
  text: z.string(),
  offsetUnit: z.literal('unicode-code-points'),
});
