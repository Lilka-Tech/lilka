import { z } from 'zod';

export const ConversationTransitionKindSchema = z.enum([
  'agent-switch',
  'model-change',
  'account-switch',
  'harness-switch',
  'acp-mode-change',
  'provider-fallback',
]);

export const ConversationTransitionSchema = z.object({
  id: z.string().uuid(),
  kind: ConversationTransitionKindSchema,
  from: z.string().min(1),
  to: z.string().min(1),
  createdAt: z.coerce.date(),
  afterMessageId: z.string().uuid().nullable().optional(),
  providerType: z.enum(['model', 'acp']).optional(),
  reason: z.string().optional(),
});

export type ConversationTransition = z.infer<typeof ConversationTransitionSchema>;

export const AppendConversationTransitionSchema = z.object({
  kind: ConversationTransitionKindSchema,
  from: z.string().min(1),
  to: z.string().min(1),
  afterMessageId: z.string().uuid().nullable().optional(),
  providerType: z.enum(['model', 'acp']).optional(),
  reason: z.string().optional(),
});

export type AppendConversationTransitionInput = z.infer<typeof AppendConversationTransitionSchema>;
