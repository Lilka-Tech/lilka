import { z } from 'zod';

export namespace MessagesDto {
  export const GenerateMessageStreamOptions = z.object({
    userPrompt: z.string().min(1, 'User prompt must not be empty'),
    conversationId: z.uuid(),
  });

  export const RespondToToolApprovalInput = z.object({
    requestId: z.string(),
    approved: z.boolean(),
    taskId: z.string(),
  });

  export const UpdateMessageInput = z.object({
    messageId: z.string(),
    content: z.string(),
  });

  export const MutationRespondToToolApprovalInput = RespondToToolApprovalInput;
}

export type GenerateMessageStreamOptions = z.infer<typeof MessagesDto.GenerateMessageStreamOptions>;
export type RespondToToolApprovalInput = z.infer<typeof MessagesDto.RespondToToolApprovalInput>;
export type UpdateMessageInput = z.infer<typeof MessagesDto.UpdateMessageInput>;

// tRPC re-exports: expose namespace members as top-level consts
export const GenerateMessageStreamOptionsSchema = MessagesDto.GenerateMessageStreamOptions;
export const MutationRespondToToolApprovalInput = MessagesDto.MutationRespondToToolApprovalInput;
