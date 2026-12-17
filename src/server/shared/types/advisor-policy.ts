import { z } from 'zod';

/** A grant is a capability boundary, not an instruction supplied by the conversation. */
export const AdvisorPolicySchema = z
  .object({
    version: z.literal(1).default(1),
    purpose: z.string().trim().min(1).max(2_000).default('Answer a bounded question and return the result.'),
    inputDescription: z.string().max(2_000).default('A self-contained task with explicitly supplied evidence.'),
    expectedOutput: z.string().max(2_000).default('Result, supporting evidence and unresolved uncertainty.'),
    control: z.enum(['consult', 'transfer']).default('consult'),
    context: z
      .object({
        maxChars: z.number().int().min(0).max(100_000).default(12_000),
        includeMemory: z.boolean().default(false),
        includeKnowledge: z.boolean().default(false),
      })
      .strict()
      .prefault({}),
    permissions: z
      .object({
        toolNames: z.array(z.string().min(1).max(200)).max(100).default([]),
        /** Explicit read-only MCP server names permitted for pure System 1 (`choice`) advisors. */
        readOnlyMcpNames: z.array(z.string().min(1).max(200)).max(50).default([]),
      })
      .strict()
      .prefault({}),
    limits: z
      .object({
        maxCalls: z.number().int().min(1).max(20).default(1),
        maxDepth: z.number().int().min(1).max(8).default(3),
        timeoutMs: z.number().int().min(100).max(300_000).default(60_000),
        maxOutputTokens: z.number().int().min(64).max(32_768).default(2_048),
      })
      .strict()
      .prefault({}),
  })
  .strict();

export type AdvisorPolicy = z.infer<typeof AdvisorPolicySchema>;

export function resolveAdvisorPolicy(value?: AdvisorPolicy | null): AdvisorPolicy {
  return AdvisorPolicySchema.parse(value ?? {});
}
