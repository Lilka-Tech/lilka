import { z } from 'zod';

export const CreateConversationSchema = z.object({});

export type CreateConversationInput = z.infer<typeof CreateConversationSchema>;

export const ConversationSchema = CreateConversationSchema.extend({
  id: z.uuid(),
}).loose();

export type ConversationDto = z.infer<typeof ConversationSchema>;

export const MutationCreateConversation = {
  input: CreateConversationSchema,
  output: ConversationSchema,
};

export const QueryConversations = {
  output: z.array(ConversationSchema),
};

export const QueryConversationById = {
  input: z.string(),
  output: ConversationSchema,
};
