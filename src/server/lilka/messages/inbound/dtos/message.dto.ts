import type { DeepPartial } from 'typeorm';
import { z } from 'zod';
import { ConversationMessageSchema } from '@/server/lilka/conversations/inbound/dtos/conversation.dto';
import { ConversationKind } from '@/server/shared/enums/conversations/conversation-kind.enum';
import { ConversationSurface } from '@/server/shared/enums/conversations/conversation-surface.enum';
import { ExecutionTargetRefSchema } from '@/server/shared/types/execution-target.type';
import type { UUID } from '@/server/shared/types/uuid';
import { createEntitySchemas } from '@/server/shared/zod/entity-zod';
import { UuidSchema } from '@/server/shared/zod/uuid.schema';
import { MessageEntity } from '../../domain/entities/message.entity';
import { GraphExecutionSchema } from '../../domain/services/decision-graph-execution-inspection';

export const MessageSchemas = createEntitySchemas(MessageEntity, {
  omitFromCreate: ['id', 'createdAt', 'conversation', 'task', 'step'],
  omitFromUpdate: ['createdAt', 'conversation', 'task', 'step'],
});

export const WorkspaceContextSchema = z.object({
  currentPath: z.string().optional(),
});

export const LocalAttachmentRefSchema = z.object({
  path: z.string().min(1).max(4096),
});

export const FileDeliverySchema = z.enum(['native', 'text']);

export const StreamContentPartSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('text'), text: z.string() }),
  z.object({
    type: z.literal('image'),
    attachmentId: z.string(),
    name: z.string(),
    mimeType: z.string(),
    size: z.number(),
    dataUrl: z.string().optional(),
    path: z.string().optional(),
    delivery: FileDeliverySchema.optional(),
  }),
  z.object({
    type: z.literal('file'),
    attachmentId: z.string(),
    name: z.string(),
    mimeType: z.string(),
    size: z.number(),
    textPreview: z.string().optional(),
    path: z.string().optional(),
    delivery: FileDeliverySchema.optional(),
  }),
]);

const FileConversationStreamAttachmentSchema = z.object({
  kind: z.literal('file').optional(),
  id: z.string().optional(),
  path: z.string().min(1).max(4096).optional(),
  name: z.string().optional(),
  mimeType: z.string().optional(),
  size: z.number().optional(),
});

export const ConversationStreamAttachmentSchema = FileConversationStreamAttachmentSchema;

export const ConversationStreamInputSchema = z
  .object({
    conversationId: UuidSchema.optional(),
    userPrompt: z.string().max(100_000),
    agentId: UuidSchema.optional(),
    title: z.string().min(1).max(200).optional(),
    kind: z.enum(ConversationKind).optional(),
    surface: z.enum(ConversationSurface).optional(),
    projectId: UuidSchema.optional(),
    commandId: UuidSchema.optional(),
    commandOrigin: z.enum(['harness', 'acp-native']).optional(),
    commandName: z.string().optional(),
    context: WorkspaceContextSchema.optional(),
    attachments: z.array(ConversationStreamAttachmentSchema).max(10).optional(),
    warmSessionId: UuidSchema.optional(),
    /** When set, supersede this user message and everything after it before
     * generating — the client's "edit user message" resends an edited prompt
     * and truncates the later (agent) messages from context. */
    editFromMessageId: UuidSchema.optional(),
    /** Set by the desktop from the authenticated Lilka account, then persisted as local active identity. */
    accountUserId: UuidSchema.optional(),
    /** Optional per-turn execution target override (account, model, or ACP harness/model). */
    executionOverride: ExecutionTargetRefSchema.nullable().optional(),
    /** Structured `@agente` / `@harness>modelo` targets referenced in the user's message. */
    mentionedTargets: z.array(ExecutionTargetRefSchema).max(16).optional(),
  })
  .refine((input) => input.userPrompt.trim().length > 0 || Boolean(input.attachments?.length), {
    message: 'A mensagem precisa ter texto ou ao menos um anexo.',
    path: ['userPrompt'],
  });

export const ConversationGenerationStatusSchema = z.enum(['pending', 'running', 'waiting_input', 'completed', 'error', 'cancelled']);
export const ContinueConversationGenerationInputSchema = z.object({
  conversationId: UuidSchema,
  agentId: UuidSchema.optional(),
  projectId: UuidSchema.optional(),
  context: WorkspaceContextSchema.optional(),
  warmSessionId: UuidSchema.optional(),
  accountUserId: UuidSchema.optional(),
  executionOverride: ExecutionTargetRefSchema.nullable().optional(),
});
export const ConversationGenerationRunIdSchema = z.object({
  runId: UuidSchema,
});
export const ResumeClosedExecutionInputSchema = ConversationGenerationRunIdSchema.extend({
  expectedVersion: z.number().int().nonnegative(),
  values: z.record(z.string(), z.unknown()),
});
export const CancelConversationGenerationInputSchema = ConversationGenerationRunIdSchema.extend({
  conversationId: UuidSchema.optional(),
});
export const QueryConversationGenerationRunsByAgentInputSchema = z.object({
  agentId: UuidSchema,
  projectId: UuidSchema.optional(),
  limit: z.number().int().min(1).max(100).optional(),
});
export const ConversationGenerationSubscriptionSchema = ConversationGenerationRunIdSchema.extend({
  fromEventIndex: z.number().int().min(0).optional(),
});
export const ConversationGenerationConversationIdSchema = z.object({
  conversationId: UuidSchema,
});
export const CompactConversationContextInputSchema = z.object({
  conversationId: UuidSchema,
  focusInstruction: z.string().trim().max(500).optional(),
});
export const ActiveConversationGenerationsInputSchema = z.object({
  conversationIds: z.array(UuidSchema).max(500),
});
export const ActiveConversationGenerationsResponseSchema = z.object({
  conversationIds: z.array(UuidSchema),
});
export const ConversationGenerationRunSchema = z.object({
  runId: UuidSchema,
  conversationId: UuidSchema,
  agentId: UuidSchema,
  status: ConversationGenerationStatusSchema,
  startedAt: z.string(),
  completedAt: z.string().optional(),
  error: z.string().optional(),
  errorCode: z.string().optional(),
  canResend: z.boolean().optional(),
  interruptedBackend: z.string().optional(),
  interruptionTimeoutMs: z.number().int().positive().optional(),
  executorKind: z.enum(['closed', 'generative', 'external']).default('generative'),
  effectivePolicyHash: z.string().optional(),
  capabilitySetHash: z.string().optional(),
  policySnapshotVersion: z.number().int().nonnegative().optional(),
  checkpointVersion: z.number().int().nonnegative().optional(),
  waitingRequestId: z.string().optional(),
  checkpointId: z.string().optional(),
  stepCount: z.number().int().nonnegative().default(0),
  effectCount: z.number().int().nonnegative().default(0),
  waitingInput: z
    .object({
      requestId: z.string(),
      version: z.number().int().nonnegative(),
      schema: z.record(z.string(), z.unknown()),
      fields: z.array(z.string()),
    })
    .optional(),
  activity: z.array(z.object({ kind: z.enum(['observation', 'effect']), ref: z.string() })).default([]),
  closedTraceDeferred: z.boolean().optional(),
  closedTrace: z
    .array(
      z.object({
        sequence: z.number().int().positive(),
        kind: z.enum(['decision', 'effect', 'stop']),
        questionKind: z.enum(['choice', 'score', 'noul']).optional(),
        confidence: z.number().optional(),
        probability: z.number().optional(),
        questionId: z.string().optional(),
        engine: z
          .object({
            kind: z.literal('decision'),
            configuredEngineId: z.string(),
            provider: z.string(),
            model: z.string().optional(),
          })
          .optional(),
        effectIdentity: z
          .object({
            proposalId: z.string(),
            capabilityId: z.string(),
            fingerprint: z.string(),
          })
          .optional(),
        threshold: z.number().optional(),
        probabilityThreshold: z.number().optional(),
        normalized: z.unknown().optional(),
        contract: z.unknown().optional(),
        argumentProvenance: z.record(z.string(), z.string()).optional(),
        fallback: z.string().optional(),
        durationMs: z.number().nonnegative(),
        outcome: z.string(),
      }),
    )
    .default([]),
  graphExecution: GraphExecutionSchema.optional(),
});
export const ConversationGenerationRunHistorySchema = ConversationGenerationRunSchema.extend({
  conversationTitle: z.string().nullable(),
  projectId: UuidSchema.nullable(),
});
export const StartConversationGenerationResponseSchema = ConversationGenerationRunSchema.pick({
  runId: true,
  conversationId: true,
  agentId: true,
  status: true,
  startedAt: true,
});

export const UpdateMessageInputSchema = MessageSchemas.update;

export const SubscriptionConversationStreamInput = ConversationStreamInputSchema;
export const SubscriptionConversationGenerationInput = ConversationGenerationSubscriptionSchema;
export const SubscriptionTaskMessageStreamInput = z.object({
  fromPartIndex: z.number().int().nonnegative().optional(),
  taskId: UuidSchema,
  executionId: UuidSchema.nullish(),
  fromSequence: z.number().int().nonnegative().optional(),
});
export const QueryHasGithubPrCapabilityInputSchema = z.object({
  agentId: UuidSchema,
});
export const QueryHasGithubPrCapabilityOutputSchema = z.object({
  hasGithubMcp: z.boolean(),
});

export const RespondAcpUserPromptInputSchema = z.object({
  runId: UuidSchema,
  requestId: z.string().min(1),
  outcome: z.enum(['answered', 'skipped', 'cancelled', 'declined']),
  answers: z
    .array(
      z.object({
        questionId: z.string().min(1),
        selectedOptionIds: z.array(z.string().min(1)).min(1),
      }),
    )
    .optional(),
  reason: z.string().optional(),
});

export const RespondAcpUserPromptResponseSchema = z.object({
  ok: z.literal(true),
});

export const SubmitA2uiActionInputSchema = z.object({
  conversationId: UuidSchema,
  agentId: UuidSchema,
  surfaceId: z.string().min(1).max(256),
  payload: z.record(z.string(), z.unknown()),
});

export const SubmitA2uiActionResponseSchema = z.object({
  status: z.literal('ok'),
  outcome: z.enum(['ack', 'user_message', 'tool']),
  userMessage: z.string().optional(),
  toolName: z.string().optional(),
  note: z.string().optional(),
});

export const TaskMessageStreamEventSchema = z
  .object({
    id: z.string(),
    sequence: z.number(),
    taskId: z.string(),
    stepId: z.string(),
    type: z.string(),
    createdAt: z.string(),
  })
  .passthrough();

export type WorkspaceContextInput = z.infer<typeof WorkspaceContextSchema>;
export type LocalAttachmentRefInput = z.infer<typeof LocalAttachmentRefSchema>;
export type StreamContentPartInput = z.infer<typeof StreamContentPartSchema>;
export type ConversationStreamInput = z.infer<typeof ConversationStreamInputSchema> & { abortSignal?: AbortSignal };
export type ContinueConversationGenerationInput = z.infer<typeof ContinueConversationGenerationInputSchema>;
export type ConversationStreamAttachmentInput = z.infer<typeof ConversationStreamAttachmentSchema>;
export type ConversationGenerationStatus = z.infer<typeof ConversationGenerationStatusSchema>;
export type ConversationGenerationRunInput = z.infer<typeof ConversationGenerationRunIdSchema>;
export type CancelConversationGenerationInput = z.infer<typeof CancelConversationGenerationInputSchema>;
export type QueryConversationGenerationRunsByAgentInput = z.infer<typeof QueryConversationGenerationRunsByAgentInputSchema>;
export type ConversationGenerationSubscriptionInput = z.infer<typeof ConversationGenerationSubscriptionSchema>;
export type ConversationGenerationConversationInput = z.infer<typeof ConversationGenerationConversationIdSchema>;
export type CompactConversationContextInput = z.infer<typeof CompactConversationContextInputSchema>;
export type ActiveConversationGenerationsInput = z.infer<typeof ActiveConversationGenerationsInputSchema>;
export type ConversationGenerationRunResponse = z.infer<typeof ConversationGenerationRunSchema>;
export type ResumeClosedExecutionInput = z.infer<typeof ResumeClosedExecutionInputSchema>;
export type StartConversationGenerationResponse = z.infer<typeof StartConversationGenerationResponseSchema>;
export type UpdateMessageInput = DeepPartial<MessageEntity> & { id: UUID };
export type SubscriptionTaskMessageStream = z.infer<typeof SubscriptionTaskMessageStreamInput>;
export type QueryHasGithubPrCapabilityInput = z.infer<typeof QueryHasGithubPrCapabilityInputSchema>;
export type QueryHasGithubPrCapabilityOutput = z.infer<typeof QueryHasGithubPrCapabilityOutputSchema>;
export type RespondAcpUserPromptInput = z.infer<typeof RespondAcpUserPromptInputSchema>;
export type RespondAcpUserPromptResponse = z.infer<typeof RespondAcpUserPromptResponseSchema>;
export type SubmitA2uiActionInput = z.infer<typeof SubmitA2uiActionInputSchema>;
export type SubmitA2uiActionResponse = z.infer<typeof SubmitA2uiActionResponseSchema>;

export const ConversationHistoryCursorSchema = z.object({ createdAt: z.string().datetime(), id: UuidSchema });
export const QueryConversationMessagesPageInputSchema = z.object({
  conversationId: UuidSchema,
  before: ConversationHistoryCursorSchema.optional(),
  search: z.string().max(200).optional(),
  limit: z.number().int().min(1).max(200).optional(),
});
export const QueryConversationMessageDetailInputSchema = z.object({ conversationId: UuidSchema, messageId: UuidSchema });
const MessageJournalCursorInputSchema = z.object({
  messageId: UuidSchema,
  afterSequence: z.number().int().nonnegative().optional(),
  afterPartIndex: z.number().int().nonnegative().optional(),
});
export const QueryConversationMessageJournalPageSchema = MessageJournalCursorInputSchema.extend({ conversationId: UuidSchema });
export const QueryTaskMessageJournalPageSchema = MessageJournalCursorInputSchema.extend({ taskId: UuidSchema });
export const MessageJournalReferencePageSchema = z.object({
  messageId: UuidSchema,
  ownerId: UuidSchema,
  representation: z.enum(['canonical-raw', 'journal-redacted']),
  source: z.discriminatedUnion('ownerKind', [
    z.object({
      type: z.literal('journal-transcript-reference'),
      version: z.literal(1),
      executionId: UuidSchema,
      throughSequence: z.number().int().nonnegative(),
      ownerKind: z.literal('conversation'),
    }),
    z.object({
      type: z.literal('journal-transcript-reference'),
      version: z.literal(1),
      executionId: UuidSchema,
      throughSequence: z.number().int().nonnegative(),
      ownerKind: z.literal('inline-child'),
    }),
    z.object({
      type: z.literal('journal-transcript-reference'),
      version: z.literal(1),
      executionId: UuidSchema,
      throughSequence: z.number().int().nonnegative(),
      ownerKind: z.literal('task'),
      taskInputMessageId: UuidSchema,
    }),
  ]),
  parts: z.array(z.object({ sequence: z.number().int().nonnegative(), partIndex: z.number().int().nonnegative(), payload: z.record(z.string(), z.unknown()) })),
  nextCursor: z.object({ afterSequence: z.number().int().nonnegative(), afterPartIndex: z.number().int().nonnegative() }).nullable(),
  done: z.boolean(),
});
// Detail is durable content, never a silently truncated UI projection.
export const ConversationMessageDetailSchema = ConversationMessageSchema.extend({
  input: z.string().nullable().optional(),
  output: z.string().nullable().optional(),
});
export const PresentedConversationMessageSchema = ConversationMessageDetailSchema.extend({
  presentation: z.object({ detailAvailable: z.literal(true), originalBytes: z.number().nonnegative(), reason: z.literal('page-budget') }).optional(),
});
export const ConversationMessagesPageSchema = z.object({
  messages: PresentedConversationMessageSchema.array(),
  nextCursor: ConversationHistoryCursorSchema.nullable(),
});

export const QueryConversationMessageContentRangeInputSchema = QueryConversationMessageDetailInputSchema.extend({
  field: z.enum(['content', 'input', 'output', 'streamParts', 'providerMetadata']),
  offset: z.number().int().nonnegative().optional(),
  limitBytes: z.number().int().min(4).max(16384).optional(),
});
export const ConversationMessageContentRangeSchema = z.object({
  field: z.enum(['content', 'input', 'output', 'streamParts', 'providerMetadata']),
  offset: z.number().int().nonnegative(),
  nextOffset: z.number().int().nonnegative().nullable(),
  totalCharacters: z.number().int().nonnegative(),
  text: z.string(),
  offsetUnit: z.literal('unicode-code-points'),
});

export const QueryTaskMessagesPageInputSchema = QueryConversationMessagesPageInputSchema.omit({ conversationId: true }).extend({ taskId: UuidSchema });
export const QueryTaskMessageDetailInputSchema = QueryConversationMessageDetailInputSchema.omit({ conversationId: true }).extend({ taskId: UuidSchema });
export const QueryTaskMessageContentRangeInputSchema = QueryConversationMessageContentRangeInputSchema.omit({ conversationId: true }).extend({
  taskId: UuidSchema,
});

export const QueryConversationGenerationReplayPageInputSchema = z.object({
  conversationId: z.string().uuid(),
  runId: z.string().uuid(),
  executionId: z.string().uuid().optional(),
  afterSequence: z.number().int().min(0).optional(),
  afterPartIndex: z.number().int().min(0).optional(),
});
export const ConversationGenerationReplayPageSchema =
  z.custom<Awaited<ReturnType<import('../../domain/services/conversation-generation-run.service').ConversationGenerationRunService['readReplayPage']>>>();

export const GenerationResourceDiagnosticsSchema =
  z.custom<Awaited<ReturnType<import('../../domain/services/conversation-generation-run.service').ConversationGenerationRunService['resourceDiagnostics']>>>();

export const QueryConversationClosedExecutionDetailsSchema = z.object({
  conversationId: z.string().uuid(),
  runId: z.string().uuid(),
  offset: z.number().int().min(0).optional(),
  sourceVersion: z.string().max(256).optional(),
});
export const ConversationClosedExecutionDetailsSchema = z.object({
  conversationId: z.string().uuid(),
  runId: z.string().uuid(),
  text: z.string(),
  offset: z.number().int().min(0),
  nextOffset: z.number().int().min(0).nullable(),
  totalCharacters: z.number().int().min(0),
  totalBytes: z.number().int().min(0),
  sourceVersion: z.string(),
  status: z.string(),
  encoding: z.literal('utf8'),
});
