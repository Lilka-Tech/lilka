import { z } from 'zod';
import { UuidSchema } from '@/server/shared/zod/uuid.schema';

export const QueryConversationChangesSchema = z.object({
  conversationId: UuidSchema,
  projectId: UuidSchema,
});

export const QueryTaskChangesSchema = z.object({
  taskId: z.string().min(1),
});

export const DiffLineSchema = z.object({
  type: z.enum(['+', '-', ' ']),
  content: z.string(),
  oldLineNumber: z.number().optional(),
  newLineNumber: z.number().optional(),
});

export const DiffHunkSchema = z.object({
  oldStart: z.number(),
  oldCount: z.number(),
  newStart: z.number(),
  newCount: z.number(),
  lines: z.array(DiffLineSchema),
});

export const FileChangeEntrySchema = z.object({
  repositoryId: z.string().min(1).optional(),
  repositoryRelativePath: z.string().optional(),
  workspaceRelativePath: z.string().optional(),
  path: z.string(),
  status: z.enum(['added', 'modified', 'deleted', 'renamed']),
  hunks: z.array(DiffHunkSchema),
  oldPath: z.string().optional(),
});

export const ConversationChangesResponseSchema = z.object({
  version: z.literal(1),
  changes: z.array(FileChangeEntrySchema),
  revisionId: z.string().nullable(),
  diffVersion: z.string(),
  lineage: z
    .object({
      id: z.string(),
      status: z.enum(['active', 'promoting', 'promoted', 'promotion_failed', 'conflicted', 'abandoned']),
      pendingFeedback: z.boolean(),
      promotionEligibleAt: z.date().nullable(),
      promotionError: z.string().nullable(),
      promotedRevisionId: z.string().nullable(),
    })
    .nullable(),
});

export const TaskChangesResponseSchema = z.object({
  changes: z.array(FileChangeEntrySchema),
  revisionId: z.string().nullable(),
});

export type QueryConversationChangesInput = z.infer<typeof QueryConversationChangesSchema>;
export type QueryTaskChangesInput = z.infer<typeof QueryTaskChangesSchema>;
