import { z } from 'zod';

export const CreateConversationSchema = z.object({});

export type CreateConversationInput = z.infer<typeof CreateConversationSchema>;

export const ConversationSchema = CreateConversationSchema.extend({
  id: z.uuid(),
}).loose();

export type ConversationDto = z.infer<typeof ConversationSchema>;

export const MutationCreateConversationInput = CreateConversationSchema;
export const MutationCreateConversationOutput = ConversationSchema;

export const QueryConversationsOutput = z.array(ConversationSchema);

export const QueryConversationByIdInput = z.string();
export const QueryConversationByIdOutput = ConversationSchema;
