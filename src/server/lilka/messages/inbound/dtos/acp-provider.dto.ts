import { z } from 'zod';

export const DiscoverAcpOptionsSchema = z.object({
  acpCommand: z.string().min(1),
  acpArgs: z.string().nullable().optional(),
  acpEnv: z.string().nullable().optional(),
});

export const AcpConfigOptionValueResponseSchema = z.object({
  value: z.string(),
  name: z.string(),
  description: z.string().nullable().optional(),
});

export const AcpConfigOptionResponseSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string().nullable().optional(),
  category: z.string().nullable().optional(),
  type: z.enum(['select', 'boolean']),
  currentValue: z.union([z.string(), z.boolean()]).nullable().optional(),
  options: AcpConfigOptionValueResponseSchema.array().optional(),
});

export const AcpSessionModeResponseSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string().nullable().optional(),
});

export const AcpSessionModeStateResponseSchema = z.object({
  currentModeId: z.string().nullable(),
  availableModes: AcpSessionModeResponseSchema.array(),
});

export const AcpDiscoveryResultResponseSchema = z.object({
  ok: z.boolean(),
  error: z.string().nullable().optional(),
  agentCapabilities: z.record(z.string(), z.unknown()).nullable().optional(),
  configOptions: AcpConfigOptionResponseSchema.array(),
  modes: AcpSessionModeStateResponseSchema.nullable(),
});

export type DiscoverAcpOptionsInput = z.infer<typeof DiscoverAcpOptionsSchema>;
export type AcpDiscoveryResultResponse = z.infer<typeof AcpDiscoveryResultResponseSchema>;
