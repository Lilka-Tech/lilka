import { z } from 'zod';
import { ExecutionBackendEntrySchema } from './execution-sequence';

/** Router participants are concrete models. ACPs cannot be safely speculated. */
export const RouterModelEntrySchema = ExecutionBackendEntrySchema.extend({ type: z.literal('model') }).strict();
export const CustomModelRouterConfigSchema = z
  .object({
    version: z.literal(1),
    candidates: z
      .array(RouterModelEntrySchema)
      .min(1)
      .max(20)
      .refine(
        (entries) => new Set(entries.map((entry) => `${entry.id}:${entry.credentialId ?? ''}`)).size === entries.length,
        'Selecione participantes diferentes.',
      ),
    decisionModel: RouterModelEntrySchema,
    synthesisModel: RouterModelEntrySchema.optional(),
    mode: z.enum(['select', 'synthesize', 'auto']),
    timeoutMs: z.number().int().min(100).max(300000),
    decisionTimeoutMs: z.number().int().min(100).max(300000),
    maxOutputTokens: z.number().int().min(1).max(32768),
    criteria: z.string().trim().min(1).max(10000),
  })
  .strict();
export type CustomModelRouterConfig = z.infer<typeof CustomModelRouterConfigSchema>;

export function routerModelEntries(config?: CustomModelRouterConfig | null) {
  return config ? [...config.candidates, config.decisionModel, ...(config.synthesisModel ? [config.synthesisModel] : [])] : [];
}
