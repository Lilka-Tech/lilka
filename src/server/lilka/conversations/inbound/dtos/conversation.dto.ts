import { z } from 'zod';
import { ConversationKind } from '@/server/shared/enums/conversations/conversation-kind.enum';
import { ConversationSurface } from '@/server/shared/enums/conversations/conversation-surface.enum';
import { MessageRole } from '@/server/shared/enums/conversations/message-role.enum';
import { MemoryExtractionStatus } from '@/server/shared/enums/memories/memory-extraction-status.enum';
import { UuidSchema } from '@/server/shared/zod/uuid.schema';

// File/image parts are persisted in the domain shape produced by the prompt
// parser and attachment resolver (`{ type, mediaType, url, delivery, ... }`),
// not the upload-time DTO shape. Fields are optional so persisted history
// (file/URL references and resolved attachments) round-trips through the
// conversation output schema instead of failing validation.
const ConversationMediaPartSchema = z.object({
  attachmentId: z.string().optional(),
  name: z.string().optional(),
  mimeType: z.string().optional(),
  mediaType: z.string().optional(),
  url: z.string().optional(),
  delivery: z.string().optional(),
  size: z.number().optional(),
  dataUrl: z.string().optional(),
  textPreview: z.string().optional(),
  path: z.string().optional(),
});

export const ConversationMessageContentPartSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('text'), text: z.string() }),
  z.object({
    type: z.literal('review-comment'),
    id: z.string(),
    filePath: z.string(),
    line: z.number().int().positive(),
    side: z.enum(['added', 'removed', 'context']),
    comment: z.string(),
    hunk: z.string(),
    revisionId: z.string(),
    diffVersion: z.string(),
    repositoryId: z.string().optional(),
    repositoryRelativePath: z.string().optional(),
    workspaceRelativePath: z.string().optional(),
  }),
  z.object({
    type: z.literal('workspace-integration'),
    title: z.literal('Trabalho integrado'),
    revisionId: z.string(),
    commitSha: z.string(),
    checkpointSha: z.string(),
    changedFiles: z.array(z.string()),
    promotedAt: z.string(),
  }),
  ConversationMediaPartSchema.extend({ type: z.literal('image') }),
  ConversationMediaPartSchema.extend({ type: z.literal('file') }),
]);

const ConversationMessagePartSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('tool-call'),
    id: z.string(),
    name: z.string(),
    input: z.string().optional(),
    output: z.string().optional(),
    agentName: z.string().nullable().optional(),
    stepName: z.string().nullable().optional(),
  }),
  z.object({
    type: z.literal('reasoning'),
    text: z.string(),
    isActive: z.boolean().optional(),
    agentName: z.string().nullable().optional(),
    stepName: z.string().nullable().optional(),
  }),
  z.object({
    type: z.literal('text'),
    text: z.string(),
    agentName: z.string().nullable().optional(),
    stepName: z.string().nullable().optional(),
  }),
]);

const ConversationToolCallSchema = z.object({
  id: z.string(),
  name: z.string(),
  input: z.string(),
  output: z.string().optional(),
});

export const ConversationMessageSchema = z.object({
  id: UuidSchema,
  workspaceSegmentId: UuidSchema.nullable().optional(),
  role: z.enum(MessageRole).optional(),
  content: z.union([z.string(), z.array(ConversationMessageContentPartSchema)]),
  attachments: z.array(z.object({ id: z.string(), name: z.string(), mimeType: z.string(), size: z.number() }).passthrough()).optional(),
  toolCalls: z.array(ConversationToolCallSchema).optional(),
  parts: z.array(ConversationMessagePartSchema).optional(),
  handoff: z.string().optional(),
  tokens: z.string().optional(),
  durationMs: z.number().optional(),
  input: z.string().max(100_000).nullable().optional(),
  output: z.string().max(200_000).nullable().optional(),
  streamParts: z
    .array(z.object({ type: z.string() }).passthrough())
    .nullable()
    .optional(),
  usage: z.record(z.string(), z.unknown()).nullable().optional(),
  finishReason: z.string().nullable().optional(),
  contextExcluded: z.boolean().optional(),
  contextExclusionReason: z.string().nullable().optional(),
  contextExcludedAt: z.date().nullable().optional(),
  providerMetadata: z.record(z.string(), z.unknown()).nullable().optional(),
  createdAt: z.date(),
});

export const CreateConversationSchema = z.object({
  title: z.string().min(1).max(200),
  kind: z.enum(ConversationKind),
  surface: z.enum(ConversationSurface).optional(),
  targetId: UuidSchema.optional(),
  targetName: z.string().nullable().optional(),
  projectId: UuidSchema.optional(),
  linkedTaskId: UuidSchema.optional(),
  baselineSha: z
    .string()
    .regex(/^[0-9a-f]{7,64}$/i, 'Must be a valid git SHA')
    .nullable()
    .optional(),
  workspaceLineageId: z.string().uuid().nullable().optional(),
  workspaceRootSelection: z.record(z.string(), z.string().uuid()).nullable().optional(),
  tigRootId: z.string().min(1).nullable().optional(),
});

export const UpdateConversationSchema = z.object({
  id: UuidSchema,
  title: z.string().min(1).max(200).optional(),
  targetId: UuidSchema.optional(),
  targetName: z.string().nullable().optional(),
  projectId: UuidSchema.nullable().optional(),
  linkedTaskId: UuidSchema.nullable().optional(),
  baselineSha: z
    .string()
    .regex(/^[0-9a-f]{7,64}$/i, 'Must be a valid git SHA')
    .nullable()
    .optional(),
  workspaceLineageId: z.string().uuid().nullable().optional(),
  workspaceRootSelection: z.record(z.string(), z.string().uuid()).nullable().optional(),
  tigRootId: z.string().min(1).nullable().optional(),
  archived: z.boolean().optional(),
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

export const ConversationListItemResponseSchema = z.object({
  id: UuidSchema,
  title: z.string(),
  kind: z.enum(ConversationKind),
  surface: z.enum(ConversationSurface),
  targetId: z.string().nullable().optional(),
  targetName: z.string().nullable().optional(),
  pinned: z.boolean().optional(),
  archived: z.boolean().optional(),
  projectId: z.string().nullable().optional(),
  linkedTaskId: z.string().nullable().optional(),
  baselineSha: z.string().nullable().optional(),
  workspaceLineageId: z.string().nullable().optional(),
  workspaceRootSelection: z.record(z.string(), z.string()).nullable().optional(),
  tigRootId: z.string().nullable().optional(),
  lastMemoryExtractionAt: z.coerce.date().nullable().optional(),
  memoryExtractionStatus: z.enum(MemoryExtractionStatus).optional(),
  memoryExtractionAttemptedAt: z.coerce.date().nullable().optional(),
  memoryExtractionSourceUpdatedAt: z.coerce.date().nullable().optional(),
  memoryExtractionError: z.string().nullable().optional(),
  memoryExtractionSummary: z.record(z.string(), z.unknown()).nullable().optional(),
  memoryExtractionPolicyVersion: z.string().nullable().optional(),
  memoryExtractionProfileId: z.string().nullable().optional(),
  memoryExtractionProfileVersion: z.number().int().nullable().optional(),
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
export type ConversationMessageInput = z.infer<typeof ConversationMessageSchema>;
export type ConversationMessageContentPart = z.infer<typeof ConversationMessageContentPartSchema>;
export type ConversationSurfaceInput = `${ConversationSurface}`;
export type ConversationResponse = Omit<z.infer<typeof ConversationResponseSchema>, 'surface'> & {
  surface: ConversationSurfaceInput;
};
export type ConversationListItemResponse = Omit<z.infer<typeof ConversationListItemResponseSchema>, 'surface'> & {
  surface: ConversationSurfaceInput;
};
export type ConversationListResponse = ConversationListItemResponse[];
export type DeleteConversationResponse = z.infer<typeof DeleteConversationResponseSchema>;
