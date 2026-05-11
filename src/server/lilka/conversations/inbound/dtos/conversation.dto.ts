import { z } from 'zod';
import { ConversationKind } from '@/server/shared/enums/conversations/conversation-kind.enum';
import { ConversationSurface } from '@/server/shared/enums/conversations/conversation-surface.enum';
import { UuidSchema } from '@/server/shared/zod/uuid.schema';

export const ConversationMessageSchema = z.object({
  id: UuidSchema,
  input: z.string().min(1).max(100_000),
  output: z.string().min(1).max(200_000),
  createdAt: z.date(),
});

export const CreateConversationSchema = z.object({
  title: z.string().min(1).max(200),
  kind: z.enum(ConversationKind),
  surface: z.enum(ConversationSurface).optional(),
  projectId: UuidSchema.optional(),
});

export const UpdateConversationSchema = z.object({
  id: UuidSchema,
  title: z.string().min(1).max(200).optional(),
  projectId: UuidSchema.nullable().optional(),
});

export const QueryConversationByIdSchema = z.object({
  id: UuidSchema,
});

export const QueryConversationsSchema = z.object({
  projectId: UuidSchema.optional(),
});

export const DeleteConversationSchema = z.object({
  id: UuidSchema,
});

export const AppendConversationMessageSchema = z.object({
  conversationId: UuidSchema,
  input: z.string().min(1).max(100_000),
  output: z.string().min(1).max(200_000),
});

export const ConversationListItemResponseSchema = z.object({
  id: UuidSchema,
  title: z.string(),
  kind: z.enum(ConversationKind),
  surface: z.enum(ConversationSurface),
  projectId: z.string().nullable().optional(),
  createdAt: z.date(),
  updatedAt: z.date(),
});

export const ConversationResponseSchema = ConversationListItemResponseSchema.extend({
  messages: z.array(ConversationMessageSchema),
});

export const ConversationListResponseSchema = z.array(ConversationListItemResponseSchema);

export const DeleteConversationResponseSchema = z.object({
  success: z.boolean(),
});

export type CreateConversationInput = z.infer<typeof CreateConversationSchema>;
export type UpdateConversationInput = z.infer<typeof UpdateConversationSchema>;
export type QueryConversationByIdInput = z.infer<typeof QueryConversationByIdSchema>;
export type QueryConversationsInput = z.infer<typeof QueryConversationsSchema>;
export type DeleteConversationInput = z.infer<typeof DeleteConversationSchema>;
export type AppendConversationMessageInput = z.infer<typeof AppendConversationMessageSchema>;
export type ConversationResponse = z.infer<typeof ConversationResponseSchema>;
export type ConversationListItemResponse = z.infer<typeof ConversationListItemResponseSchema>;
export type ConversationListResponse = z.infer<typeof ConversationListResponseSchema>;
export type DeleteConversationResponse = z.infer<typeof DeleteConversationResponseSchema>;
