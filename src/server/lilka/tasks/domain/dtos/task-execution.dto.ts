import { z } from 'zod';
import { ConversationMessageType } from '@/server/shared/enums/conversations/conversation-message-type.enum';
import { MessageRole } from '@/server/shared/enums/conversations/message-role.enum';
import { TaskStatus } from '@/server/shared/enums/workflows/task-status.enum';
import { TaskType } from '@/server/shared/enums/workflows/task-type.enum';

const JsonValue: z.ZodType<unknown> = z.lazy(() =>
  z.union([z.string(), z.number(), z.boolean(), z.null(), z.array(JsonValue), z.record(z.string(), JsonValue)]),
);
const UsageSchema = z
  .object({
    inputTokens: z.number().optional(),
    outputTokens: z.number().optional(),
    totalTokens: z.number().optional(),
    promptTokens: z.number().optional(),
    completionTokens: z.number().optional(),
    reasoningTokens: z.number().optional(),
    cachedInputTokens: z.number().optional(),
  })
  .passthrough();

export const TaskExecutionEventSchema = z.object({
  id: z.string(),
  sequence: z.number(),
  taskId: z.string(),
  stepId: z.string().optional(),
  stepName: z.string().optional(),
  agentName: z.string().optional(),
  source: z.enum(['task', 'step', 'message']).default('task'),
  kind: z.string(),
  type: z.union([z.nativeEnum(ConversationMessageType), z.string()]),
  status: z.nativeEnum(TaskStatus).optional(),
  text: z.string().optional(),
  textDelta: z.string().optional(),
  delta: z.string().optional(),
  toolName: z.string().optional(),
  input: JsonValue.optional(),
  args: JsonValue.optional(),
  output: JsonValue.optional(),
  result: JsonValue.optional(),
  error: z.string().optional(),
  passed: z.boolean().optional(),
  feedback: z.string().optional(),
  attempt: z.number().optional(),
  maxRetries: z.number().optional(),
  returnToStepId: z.string().optional(),
  messageId: z.string().optional(),
  finishReason: z.string().nullable().optional(),
  usage: UsageSchema.optional(),
  task: z.unknown().optional(),
  createdAt: z.string(),
});

export const TaskExecutionMessageSchema = z.object({
  id: z.string(),
  taskId: z.string().nullable().optional(),
  stepId: z.string().nullable().optional(),
  role: z.nativeEnum(MessageRole),
  content: JsonValue.optional(),
  input: z.string().nullable().optional(),
  output: z.string().nullable().optional(),
  streamParts: z
    .array(z.object({ type: z.string() }).passthrough())
    .nullable()
    .optional(),
  usage: UsageSchema.optional(),
  finishReason: z.string().nullable().optional(),
  createdAt: z.coerce.date(),
});

export const TaskExecutionTimelineSchema = z.object({
  task: z.object({
    id: z.string(),
    type: z.nativeEnum(TaskType),
    status: z.nativeEnum(TaskStatus),
    input: z.string().nullable(),
    output: z.string().nullable().optional(),
    agencyId: z.string().nullable().optional(),
    stepId: z.string().nullable().optional(),
    commandId: z.string().nullable().optional(),
    agentId: z.string().nullable().optional(),
    targetStepId: z.string().nullable().optional(),
    dependsOnTaskId: z.string().nullable().optional(),
    completedStepIds: z.string().array().nullish(),
    stepExecutions: z.array(z.object({ stepId: z.string() }).passthrough()).nullish(),
    agencyVersionId: z.string().nullable().optional(),
    agencyVersionLabel: z.string().nullable().optional(),
    agentVersions: z.array(z.object({ stepId: z.string() }).passthrough()).nullish(),
    tokensIn: z.number().nullable().optional(),
    tokensOut: z.number().nullable().optional(),
    costUsd: z.number().nullable().optional(),
    durationMs: z.number().nullable().optional(),
    createdAt: z.coerce.date(),
    updatedAt: z.coerce.date().optional(),
  }),
  messages: z.array(TaskExecutionMessageSchema),
  events: z.array(TaskExecutionEventSchema).default([]),
  isLive: z.boolean(),
});

export type TaskExecutionEvent = z.infer<typeof TaskExecutionEventSchema>;
export type TaskExecutionTimeline = z.infer<typeof TaskExecutionTimelineSchema>;
export type TaskExecutionMessage = z.infer<typeof TaskExecutionMessageSchema>;
