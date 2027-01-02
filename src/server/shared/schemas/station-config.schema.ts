import { z } from 'zod';
import type { StationHarness, StepStationConfig } from '@/server/shared/types/agency.type';

const NamesSchema = z.array(z.string().trim().min(1));

export const StationHarnessSchema = z.strictObject({
  toolNames: NamesSchema.optional(),
  skillNames: NamesSchema.optional(),
  mcpNames: NamesSchema.optional(),
  userMemory: z.boolean().optional(),
  projectMemory: z.boolean().optional(),
  knowledge: z.boolean().optional(),
  skillMarkdown: z.boolean().optional(),
}) satisfies z.ZodType<StationHarness>;

export const StepPreCheckConfigSchema = z
  .strictObject({
    mode: z.literal('auto').optional(),
    command: z.string().min(1).optional(),
    toolName: z.string().min(1).optional(),
    args: z.record(z.string(), z.unknown()).optional(),
    timeoutMs: z.number().int().min(1_000).max(1_800_000).optional(),
  })
  .refine((value) => value.mode === 'auto' || Boolean(value.command?.trim() || value.toolName?.trim()), {
    message: 'preCheck must define mode: "auto", command, or toolName.',
  });

export const StepStationConfigSchema = z.strictObject({
  onMaxRetriesExceeded: z.enum(['fail', 'bypass']).optional(),
  preCheck: StepPreCheckConfigSchema.optional(),
  harness: StationHarnessSchema.optional(),
}) satisfies z.ZodType<StepStationConfig>;
