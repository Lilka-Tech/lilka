import { z } from 'zod';

const measuredNumber = z.number().finite().nonnegative();
/** Allowlist only presentation telemetry; provider metadata may contain unrelated data. */
export const GenerationMetricsSchema = z.object({
  version: z.literal(1),
  source: z.literal('lilka-observed-ai-stream'),
  tokenSource: z.literal('provider-step-usage'),
  timeToFirstDeltaMs: measuredNumber.optional(),
  outputTokens: measuredNumber.optional(),
  generationIntervalMs: measuredNumber.positive().optional(),
  outputTokensPerSecond: measuredNumber.optional(),
  measuredSteps: measuredNumber.int().positive().optional(),
});
