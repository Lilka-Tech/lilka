import { z } from 'zod';

export namespace MessagesDto {
  export const WorkspaceContext = z.object({
    currentPath: z.string().optional(),
  });

  export const StreamInput = z.object({
    taskId: z.uuid(),
    userPrompt: z.string().min(1, 'User prompt must not be empty'),
    agentId: z.uuid(),
    context: WorkspaceContext.optional(),
  });

  export const UpdateMessageInput = z.object({
    messageId: z.string(),
    content: z.string(),
  });

  export const SubscriptionStreamInput = StreamInput;
}

export type StreamInput = z.infer<typeof MessagesDto.StreamInput>;
export type UpdateMessageInput = z.infer<typeof MessagesDto.UpdateMessageInput>;
export type WorkspaceContext = z.infer<typeof MessagesDto.WorkspaceContext>;

export const SubscriptionStreamInput = MessagesDto.SubscriptionStreamInput;
