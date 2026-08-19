import { z } from 'zod';
import { UuidSchema } from '@/server/shared/zod/uuid.schema';

export const QueryConversationChangesSchema = z.object({
  conversationId: UuidSchema,
  projectId: UuidSchema,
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
  path: z.string(),
  status: z.enum(['added', 'modified', 'deleted', 'renamed']),
  hunks: z.array(DiffHunkSchema),
  oldPath: z.string().optional(),
});

export const ConversationChangesResponseSchema = z.array(FileChangeEntrySchema);

export type QueryConversationChangesInput = z.infer<typeof QueryConversationChangesSchema>;
