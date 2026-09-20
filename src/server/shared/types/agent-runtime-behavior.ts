import { z } from 'zod';
import { type RuntimeContextBehaviorKey } from '@/server/shared/types/runtime-context-behavior';

export const AGENT_RUNTIME_PROFILE_IDS = ['inherit', 'generative-assistant', 'jev-operator', 'research-memory', 'minimal-executor', 'custom'] as const;

export type AgentRuntimeProfileId = (typeof AGENT_RUNTIME_PROFILE_IDS)[number];

export const AgentRuntimeBehaviorOverrideEntrySchema = z
  .object({
    enabled: z.boolean().optional(),
    prompts: z.record(z.string(), z.string()).optional(),
  })
  .strict();

export type AgentRuntimeBehaviorOverrideEntry = z.infer<typeof AgentRuntimeBehaviorOverrideEntrySchema>;

export const AgentRuntimeBehaviorOverridesSchema = z.record(z.string(), AgentRuntimeBehaviorOverrideEntrySchema).nullable().optional();

export type AgentRuntimeBehaviorOverrides = Partial<Record<RuntimeContextBehaviorKey, AgentRuntimeBehaviorOverrideEntry>>;

export const AgentRuntimeProfileIdSchema = z.enum(AGENT_RUNTIME_PROFILE_IDS);

export function countRuntimeBehaviorOverrides(
  profile: AgentRuntimeProfileId | null | undefined,
  overrides: AgentRuntimeBehaviorOverrides | null | undefined,
): number {
  if (profile && profile !== 'inherit' && profile !== 'custom') return 1;
  return Object.keys(overrides ?? {}).length;
}
