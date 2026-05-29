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

export const ConversationStreamAttachmentSchema = z.object({
  id: z.string().optional(),
  path: z.string().min(1).max(4096).optional(),
  name: z.string().optional(),
  mimeType: z.string().optional(),
  size: z.number().optional(),
});

export const ConversationStreamInputSchema = z.object({
  conversationId: UuidSchema.optional(),
  userPrompt: z.string().min(1, 'User prompt must not be empty').max(100_000),
  agentId: UuidSchema.optional(),
  title: z.string().min(1).max(200).optional(),
  kind: z.enum(ConversationKind).optional(),
  surface: z.enum(ConversationSurface).optional(),
  projectId: UuidSchema.optional(),
  context: WorkspaceContextSchema.optional(),
  attachments: z.array(ConversationStreamAttachmentSchema).max(10).optional(),
});

export const UpdateMessageInputSchema = MessageSchemas.update;

export const SubscriptionConversationStreamInput = ConversationStreamInputSchema;
export const SubscriptionTaskMessageStreamInput = z.object({ taskId: UuidSchema });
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
export type UpdateMessageInput = DeepPartial<MessageEntity> & { id: UUID };
export type SubscriptionTaskMessageStream = z.infer<typeof SubscriptionTaskMessageStreamInput>;
