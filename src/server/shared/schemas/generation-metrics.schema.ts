import { z } from 'zod';

const measuredNumber = z.number().finite().nonnegative();
/** Allowlist only presentation telemetry; provider metadata may contain unrelated data. */
export const GenerationMetricsSchema = z.object({
  version: z.literal(1),
  source: z.enum(['lilka-observed-ai-stream', 'lilka-observed-generation']),
  tokenSource: z.enum(['provider-step-usage', 'text-estimate']),
  requestDurationMs: measuredNumber.optional(),
  requestTimeToFirstTokenMs: measuredNumber.optional(),
  estimatedOutputTokens: measuredNumber.int().optional(),
  timeToFirstDeltaMs: measuredNumber.optional(),
  outputTokens: measuredNumber.optional(),
  generationIntervalMs: measuredNumber.positive().optional(),
  outputTokensPerSecond: measuredNumber.optional(),
  measuredSteps: measuredNumber.int().positive().optional(),
});
