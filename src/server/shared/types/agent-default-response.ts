import { z } from 'zod';

export const AgentDefaultResponseSchema = z.object({
  id: z.string().uuid(),
  label: z.string().trim().min(1).max(120),
  text: z.string().trim().min(1).max(4000),
});

export const AgentDefaultResponsesSchema = z
  .array(AgentDefaultResponseSchema)
  .max(16)
  .superRefine((responses, ctx) => {
    const ids = new Set<string>();
    for (const [index, response] of responses.entries()) {
      if (ids.has(response.id)) ctx.addIssue({ code: 'custom', path: [index, 'id'], message: 'Duplicate default response ID' });
      ids.add(response.id);
    }
  });

export type AgentDefaultResponse = z.infer<typeof AgentDefaultResponseSchema>;
