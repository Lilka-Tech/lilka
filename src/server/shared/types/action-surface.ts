import type { JSONSchema7 } from 'json-schema';
import { z } from 'zod';

export const ActionProviderIdSchema = z.enum(['tools', 'mcp', 'skills', 'filesystem']);
export type BuiltinActionProviderId = z.infer<typeof ActionProviderIdSchema>;
export type ActionProviderId = string;
/** User/agent persistence: only provider timeout is configurable; surface size and providers are derived at runtime. */
export const ActionSurfacePersistedConfigSchema = z.object({
  providerTimeoutMs: z.number().int().min(100).max(60000).default(10000),
});

/** Accepts legacy persisted fields but only providerTimeoutMs is stored intentionally. */
export const ActionSurfaceConfigSchema = ActionSurfacePersistedConfigSchema.extend({
  maxActions: z.number().int().min(4).max(255).optional(),
  maxSteps: z.number().int().min(1).max(100).optional(),
  enabledProviders: z.array(z.string().min(1).max(128)).max(32).optional(),
});
export type ActionSurfaceConfig = z.infer<typeof ActionSurfaceConfigSchema>;
export type ActionSurfacePersistedConfig = z.infer<typeof ActionSurfacePersistedConfigSchema>;

export function normalizePersistedActionSurface(config: Partial<ActionSurfaceConfig> | null | undefined): ActionSurfacePersistedConfig | null | undefined {
  if (config === undefined) return undefined;
  if (config === null) return null;
  return ActionSurfacePersistedConfigSchema.parse(config);
}
export type ActionFieldSchema = JSONSchema7;
export type ActionPolicy = {
  risk: 'low' | 'medium' | 'high';
  requiresApproval: boolean;
  reversible: boolean;
  allowed: boolean;
};
export type ActionCandidate = {
  id: string;
  providerId: ActionProviderId;
  /** When set, classifies the action for surface presentation (navigation vs effect). */
  choiceKind?: 'navigation' | 'effect';
  label: string;
  description: string;
  toolName?: string;
  fixedArgs: Record<string, unknown>;
  generatedFields: Record<string, ActionFieldSchema>;
  generation?: { mode: 'delegated'; modelId: string };
  policy: ActionPolicy;
};
export type ActionObservation = {
  providerId: ActionProviderId;
  summary: string;
  error?: string;
};
export type ActionSurface = {
  version: number;
  observations: ActionObservation[];
  actions: ActionCandidate[];
};
export type ActionResult = {
  success: boolean;
  uncertain?: boolean;
  action: ActionCandidate;
  result?: unknown;
  error?: string;
  code?: string;
};
export type ActionSurfaceTraceEvent = {
  phase: 'observation' | 'discovery' | 'surface' | 'choice' | 'generate' | 'execution' | 'result';
  at: string;
  providerId?: ActionProviderId;
  actionId?: string;
  detail: unknown;
};

export const ActionSurfaceTraceEventSchema = z.object({
  phase: z.enum(['observation', 'discovery', 'surface', 'choice', 'generate', 'execution', 'result']),
  at: z.string(),
  providerId: z.string().optional(),
  actionId: z.string().optional(),
  detail: z.unknown(),
});
export type ActionSurfaceChunk = {
  type: 'action-surface';
  eventId: string;
  payload: ActionSurfaceTraceEvent;
};
