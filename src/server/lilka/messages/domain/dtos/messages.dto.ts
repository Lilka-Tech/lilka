import { z } from 'zod';

export class MessagesDtoHelper {
  static GenerateMessageStreamOptionsSchema = z.object({
    userPrompt: z.string().min(1, 'User prompt must not be empty'),
    conversationId: z.uuid(),
  });

  static MutationRespondToToolApprovalInput = z.object({
    requestId: z.string(),
    approved: z.boolean(),
    taskId: z.string(),
  });
}

export type GenerateMessageStreamOptions = z.infer<
  typeof MessagesDtoHelper.GenerateMessageStreamOptionsSchema
>;
export type RespondToToolApprovalInput = z.infer<
  typeof MessagesDtoHelper.MutationRespondToToolApprovalInput
>;

// tRPC re-exports: expose Helper members as top-level consts
export const GenerateMessageStreamOptionsSchema =
  MessagesDtoHelper.GenerateMessageStreamOptionsSchema;
export const MutationRespondToToolApprovalInput =
  MessagesDtoHelper.MutationRespondToToolApprovalInput;
