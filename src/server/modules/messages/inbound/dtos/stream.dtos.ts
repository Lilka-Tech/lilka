import { z } from 'zod';

const WorkspaceContextSchema = z.object({
  currentPath: z.string().optional(),
});

export const SubscriptionStreamInput = z.object({
  taskId: z.uuid(),
  userPrompt: z.string(),
  agentIdOverride: z.uuid().optional(),
  context: WorkspaceContextSchema.optional(),
});

export type StreamInput = z.infer<typeof SubscriptionStreamInput>;
export type WorkspaceContext = z.infer<typeof WorkspaceContextSchema>;
