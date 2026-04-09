import { z } from 'zod';

export const GenerateMessageStreamOptionsSchema = z.object({
  userPrompt: z.string(),
  conversationId: z.uuid(),
});

export type GenerateMessageStreamOptions = z.infer<typeof GenerateMessageStreamOptionsSchema>;
