import { z } from 'zod';
import { ConversationProcessingPolicySchema } from '../types/conversation-processing';

const reference = z.string().min(1).max(300).nullable();
export const PortableConversationProcessingPolicySchema = ConversationProcessingPolicySchema.safeExtend({
  decisionAgentId: reference,
  draftingAgentId: reference,
  routes: z
    .array(
      ConversationProcessingPolicySchema.shape.routes.element.extend({
        targetId: reference,
      }),
    )
    .max(20),
});
export type PortableConversationProcessingPolicy = z.infer<typeof PortableConversationProcessingPolicySchema>;

export async function mapConversationProcessingReferences(
  value: unknown,
  resolve: (kind: 'agent' | 'knowledge', id: string) => Promise<string | null>,
): Promise<PortableConversationProcessingPolicy | null> {
  if (value == null) return null;
  const policy = PortableConversationProcessingPolicySchema.parse(value);
  return {
    ...policy,
    decisionAgentId: policy.decisionAgentId ? await resolve('agent', policy.decisionAgentId) : null,
    draftingAgentId: policy.draftingAgentId ? await resolve('agent', policy.draftingAgentId) : null,
    routes: await Promise.all(
      policy.routes.map(async (route) => ({
        ...route,
        targetId:
          route.targetId && (route.destination === 'instruction' || route.destination === 'knowledge')
            ? await resolve(route.destination === 'instruction' ? 'agent' : 'knowledge', route.targetId)
            : null,
      })),
    ),
  };
}
