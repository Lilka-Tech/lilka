import { z } from 'zod';

export const SubscriptionStreamInput = z.object({
  agentId: z.string().uuid(),
  conversationId: z.string().uuid(),
  userPrompt: z.string(),
  agencyId: z.string().uuid().optional(),
  stepId: z.string().uuid().optional(),
  commandId: z.string().uuid().optional(),
});

export type StreamInput = z.infer<typeof SubscriptionStreamInput>;
