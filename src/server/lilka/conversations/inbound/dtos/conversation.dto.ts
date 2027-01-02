import { z } from 'zod';
import { WorkspaceRequestSchema, WorkspaceSelectionSchema } from '@/server/lilka/projects/worktrees/inbound/dtos/worktree.dto';
import { ConversationKind } from '@/server/shared/enums/conversations/conversation-kind.enum';
import { ConversationSurface } from '@/server/shared/enums/conversations/conversation-surface.enum';
import { MessageRole } from '@/server/shared/enums/conversations/message-role.enum';
import { MemoryExtractionStatus } from '@/server/shared/enums/memories/memory-extraction-status.enum';
import { AppendConversationTransitionSchema, ConversationTransitionSchema } from '@/server/shared/types/conversation-transition.type';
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
  role: z.enum(MessageRole).optional(),
  content: z.union([z.string(), z.array(ConversationMessageContentPartSchema)]),
  /** Stable author id (account when signed in, otherwise installation-local). Never a photo. */
  authorId: z.string().nullable().optional(),
  /** Frozen author display name captured at send time, surfaced on hover. */
  authorName: z.string().nullable().optional(),
  attachments: z.array(z.object({ id: z.string(), name: z.string(), mimeType: z.string(), size: z.number() }).passthrough()).optional(),
  toolCalls: z.array(ConversationToolCallSchema).optional(),
  parts: z.array(ConversationMessagePartSchema).optional(),
  handoff: z.string().optional(),
  tokens: z.string().optional(),
  durationMs: z.number().optional(),
  generationRunId: z.string().nullable().optional(),
  lifecycleStatus: z.enum(['accepted', 'generating', 'completed', 'failed', 'cancelled']).optional(),
  generationStartedAt: z.coerce.date().nullable().optional(),
  firstPartAt: z.coerce.date().nullable().optional(),
  completedAt: z.coerce.date().nullable().optional(),
  failedAt: z.coerce.date().nullable().optional(),
  cancelledAt: z.coerce.date().nullable().optional(),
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
  stepId: z.string().nullable().optional(),
  taskId: z.string().nullable().optional(),
  createdAt: z.date(),
});

export const ConversationContextCheckpointSchema = z.object({
  id: z.string(),
  version: z.number().int().positive(),
  summary: z.string().min(1),
  detailAvailable: z.boolean().optional(),
  summaryCharacters: z.number().nonnegative().optional(),
  createdAt: z.coerce.date(),
  sourceMessageIds: z.array(z.string()),
  sourceMessageCount: z.number().int().nonnegative(),
  coveredUntilMessageId: z.string().nullable().optional(),
  tokensBefore: z.number().int().nonnegative(),
  summaryTokens: z.number().int().nonnegative(),
  retainedTokens: z.number().int().nonnegative(),
  tokensAfter: z.number().int().nonnegative(),
  fallbackUsed: z.boolean(),
  backend: z.enum(['model', 'acp']),
  continuity: z.enum(['replaced', 'not_retransmitted']),
});

export const CreateConversationSchema = z.object({
  title: z.string().trim().min(1).max(200),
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
  workspaceSelection: WorkspaceSelectionSchema.nullable().optional(),
  workspace: WorkspaceRequestSchema.optional(),
});

export const UpdateConversationSchema = z.object({
  id: UuidSchema,
  title: z.string().trim().min(1).max(200).optional(),
  targetId: UuidSchema.optional(),
  targetName: z.string().nullable().optional(),
  projectId: UuidSchema.nullable().optional(),
  linkedTaskId: UuidSchema.nullable().optional(),
  baselineSha: z
    .string()
    .regex(/^[0-9a-f]{7,64}$/i, 'Must be a valid git SHA')
    .nullable()
    .optional(),
  workspaceSelection: WorkspaceSelectionSchema.nullable().optional(),
  archived: z.never().optional(),
  settled: z.boolean().optional(),
  acpOptions: z.record(z.string(), z.unknown()).nullable().optional(),
  appendTransition: AppendConversationTransitionSchema.optional(),
  updatedAt: z.coerce.date().optional(),
});

export const QueryConversationByIdSchema = z.object({
  id: UuidSchema,
});

export const QueryConversationsSchema = z.object({
  projectId: UuidSchema.optional(),
  scope: z.enum(['all', 'home']).optional(),
});

export const CreateSideChatSchema = z.object({
  parentConversationId: UuidSchema,
  title: z.string().trim().min(1).max(200).optional(),
  /** Whether the subagent receives the parent's message history as hidden
   * session context. Fixed at creation. Defaults to true (legacy behavior). */
  parentHistoryAccess: z.boolean().optional(),
});

export const QuerySideChildrenSchema = z.object({
  parentConversationId: UuidSchema,
});

export const SetSideChatHistoryAccessSchema = z.object({
  conversationId: UuidSchema,
  parentHistoryAccess: z.boolean(),
});

export const TakeOverSubagentSchema = z.object({
  conversationId: UuidSchema,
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
  settled: z.boolean().optional(),
  projectId: z.string().nullable().optional(),
  linkedTaskId: z.string().nullable().optional(),
  parentConversationId: z.string().nullable().optional(),
  parentHistoryAccess: z.boolean().optional(),
  isSubagent: z.boolean().optional(),
  userControlled: z.boolean().optional(),
  baselineSha: z.string().nullable().optional(),
  workspaceSelection: WorkspaceSelectionSchema.nullable().optional(),
  lastMemoryExtractionAt: z.coerce.date().nullable().optional(),
  memoryExtractionStatus: z.enum(MemoryExtractionStatus).optional(),
  memoryExtractionAttemptedAt: z.coerce.date().nullable().optional(),
  memoryExtractionSourceUpdatedAt: z.coerce.date().nullable().optional(),
  memoryExtractionError: z.string().nullable().optional(),
  memoryExtractionSummary: z.record(z.string(), z.unknown()).nullable().optional(),
  memoryExtractionPolicyVersion: z.string().nullable().optional(),
  memoryExtractionProfileId: z.string().nullable().optional(),
  memoryExtractionProfileVersion: z.number().int().nullable().optional(),
  acpOptions: z.record(z.string(), z.unknown()).nullable().optional(),
  createdAt: z.date(),
  updatedAt: z.date(),
});

export const ConversationResponseSchema = ConversationListItemResponseSchema.extend({
  messages: z.array(ConversationMessageSchema),
  contextCheckpoints: z.array(ConversationContextCheckpointSchema).default([]),
  contextCheckpointCursor: z.number().nullable().optional(),
  transitions: z.array(ConversationTransitionSchema).default([]),
});

export const ConversationListResponseSchema = z.array(ConversationListItemResponseSchema);

export const DeleteConversationResponseSchema = z.object({
  success: z.boolean(),
});

export type CreateConversationInput = z.infer<typeof CreateConversationSchema>;
export type UpdateConversationInput = z.infer<typeof UpdateConversationSchema>;
export type QueryConversationByIdInput = z.infer<typeof QueryConversationByIdSchema>;
export type QueryConversationsInput = z.infer<typeof QueryConversationsSchema>;
export type CreateSideChatInput = z.infer<typeof CreateSideChatSchema>;
export type QuerySideChildrenInput = z.infer<typeof QuerySideChildrenSchema>;
export type SetSideChatHistoryAccessInput = z.infer<typeof SetSideChatHistoryAccessSchema>;
export type TakeOverSubagentInput = z.infer<typeof TakeOverSubagentSchema>;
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

export const QueryConversationCheckpointPageSchema = z.object({
  id: z.string(),
  beforeVersion: z.number().int().positive().optional(),
  limit: z.number().int().min(1).max(32).optional(),
});
export const ConversationCheckpointPageSchema = z.object({ checkpoints: z.array(ConversationContextCheckpointSchema), nextVersion: z.number().nullable() });
export const QueryConversationCheckpointRangeSchema = z.object({
  id: z.string(),
  checkpointId: z.string(),
  field: z.enum(['summary', 'sourceReferences']),
  offset: z.number().int().nonnegative().optional(),
  limitBytes: z.number().int().min(4).max(16384).optional(),
});
export const ConversationCheckpointRangeSchema = z.object({
  field: z.enum(['summary', 'sourceReferences']),
  offset: z.number().int().nonnegative(),
  nextOffset: z.number().int().nonnegative().nullable(),
  totalCharacters: z.number().int().nonnegative(),
  text: z.string(),
  offsetUnit: z.literal('unicode-code-points'),
});

// Reconstructed contract: import markdown into a conversation.
export const ImportConversationMarkdownSchema = z.object({
  markdown: z.string(),
  filename: z.string().nullable().optional(),
  title: z.string().nullable().optional(),
  targetId: z.string().nullable().optional(),
  targetName: z.string().nullable().optional(),
  kind: z.string().nullable().optional(),
  surface: z.string().nullable().optional(),
  projectId: z.string().nullable().optional(),
});
