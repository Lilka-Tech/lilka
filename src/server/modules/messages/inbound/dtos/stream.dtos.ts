import { z } from 'zod';

export const SubscriptionStreamInput = z.object({
  taskId: z.string().uuid(),
  userPrompt: z.string(),
  agentIdOverride: z.string().uuid().optional(),
});

export type StreamInput = z.infer<typeof SubscriptionStreamInput>;
