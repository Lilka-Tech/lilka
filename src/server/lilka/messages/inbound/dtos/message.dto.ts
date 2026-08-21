import type { DeepPartial } from 'typeorm';
import { createEntitySchemas } from 'typeorm-zod';
import { z } from 'zod';
import { ConversationKind } from '@/server/shared/enums/conversations/conversation-kind.enum';
import { ConversationSurface } from '@/server/shared/enums/conversations/conversation-surface.enum';
import type { UUID } from '@/server/shared/types/uuid';
import { UuidSchema } from '@/server/shared/zod/uuid.schema';
import { MessageEntity } from '../../domain/entities/message.entity';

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

export const ReviewCommentStreamAttachmentSchema = z
  .object({
    kind: z.literal('review-comment'),
    id: z.string().min(1),
    filePath: z.string().min(1).max(4096),
    line: z.number().int().positive(),
    side: z.enum(['added', 'removed', 'context']),
    comment: z.string().trim().min(1).max(8_000),
    hunk: z.string().max(20_000),
    revisionId: z.string().min(1),
    diffVersion: z.string().min(1),
    scopeId: z.string().min(1).optional(),
    snapshotId: z.string().min(1).optional(),
    changeVersion: z.number().int().nonnegative().optional(),
    repositoryId: z.string().min(1).optional(),
    repositoryRelativePath: z.string().optional(),
    workspaceRelativePath: z.string().optional(),
  })
  .strict();

export const ConversationStreamAttachmentSchema = z.union([FileConversationStreamAttachmentSchema, ReviewCommentStreamAttachmentSchema]);

export const ConversationStreamInputSchema = z
  .object({
    conversationId: UuidSchema.optional(),
    userPrompt: z.string().max(100_000),
    agentId: UuidSchema.optional(),
    title: z.string().min(1).max(200).optional(),
    kind: z.enum(ConversationKind).optional(),
    surface: z.enum(ConversationSurface).optional(),
    projectId: UuidSchema.optional(),
    context: WorkspaceContextSchema.optional(),
    attachments: z.array(ConversationStreamAttachmentSchema).max(10).optional(),
    warmSessionId: UuidSchema.optional(),
  })
  .refine((input) => input.userPrompt.trim().length > 0 || Boolean(input.attachments?.length), {
    message: 'A mensagem precisa ter texto ou ao menos um anexo.',
    path: ['userPrompt'],
  });

export const ConversationGenerationStatusSchema = z.enum(['pending', 'running', 'completed', 'error', 'cancelled']);
export const ConversationGenerationRunIdSchema = z.object({ runId: UuidSchema });
export const QueryConversationGenerationRunsByAgentInputSchema = z.object({
  agentId: UuidSchema,
  projectId: UuidSchema.optional(),
  limit: z.number().int().min(1).max(100).optional(),
});
export const ConversationGenerationSubscriptionSchema = ConversationGenerationRunIdSchema.extend({
  fromEventIndex: z.number().int().min(0).optional(),
});
export const ConversationGenerationConversationIdSchema = z.object({ conversationId: UuidSchema });
export const ConversationGenerationRunSchema = z.object({
  runId: UuidSchema,
  conversationId: UuidSchema,
  agentId: UuidSchema,
  status: ConversationGenerationStatusSchema,
  startedAt: z.string(),
  completedAt: z.string().optional(),
  error: z.string().optional(),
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
  taskId: UuidSchema,
  executionId: UuidSchema.nullish(),
  fromSequence: z.number().int().nonnegative().optional(),
});
export const QueryHasGithubPrCapabilityInputSchema = z.object({ agentId: UuidSchema });
export const QueryHasGithubPrCapabilityOutputSchema = z.object({ hasGithubMcp: z.boolean() });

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
export type ConversationStreamAttachmentInput = z.infer<typeof ConversationStreamAttachmentSchema>;
export type ConversationGenerationStatus = z.infer<typeof ConversationGenerationStatusSchema>;
export type ConversationGenerationRunInput = z.infer<typeof ConversationGenerationRunIdSchema>;
export type QueryConversationGenerationRunsByAgentInput = z.infer<typeof QueryConversationGenerationRunsByAgentInputSchema>;
export type ConversationGenerationSubscriptionInput = z.infer<typeof ConversationGenerationSubscriptionSchema>;
export type ConversationGenerationConversationInput = z.infer<typeof ConversationGenerationConversationIdSchema>;
export type ConversationGenerationRunResponse = z.infer<typeof ConversationGenerationRunSchema>;
export type StartConversationGenerationResponse = z.infer<typeof StartConversationGenerationResponseSchema>;
export type UpdateMessageInput = DeepPartial<MessageEntity> & { id: UUID };
export type SubscriptionTaskMessageStream = z.infer<typeof SubscriptionTaskMessageStreamInput>;
export type QueryHasGithubPrCapabilityInput = z.infer<typeof QueryHasGithubPrCapabilityInputSchema>;
export type QueryHasGithubPrCapabilityOutput = z.infer<typeof QueryHasGithubPrCapabilityOutputSchema>;
