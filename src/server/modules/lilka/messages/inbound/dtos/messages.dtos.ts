import { z } from 'zod';

export const GenerateMessageStreamOptionsSchema = z.object({
  userPrompt: z.string(),
  conversationId: z.uuid(),
});

export type GenerateMessageStreamOptions = z.infer<typeof GenerateMessageStreamOptionsSchema>;

export const MutationRespondToToolApprovalInput = z.object({
  requestId: z.string(),
  approved: z.boolean(),
  taskId: z.string(),
});

export type RespondToToolApprovalInput = z.infer<typeof MutationRespondToToolApprovalInput>;
