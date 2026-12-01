import { z } from 'zod';
import { McpTransport, normalizeMcpTransport } from '@/server/shared/enums/tools/mcp-transport.enum';
import { omitDefaults, parseYamlObject, serializeYamlObject } from './dotagents-yaml.codec';

// biome-ignore-start lint/style/useNamingConvention: Portable DotAgents YAML schemas use snake_case field names.

export const DOTAGENTS_MCP_SCHEMA_VERSION = 1 as const;

export const DotAgentsMcpServerPolicySchema = z
  .object({
    requires_approval: z.boolean().default(false),
    default_allow: z.boolean().default(true),
    allowed_tools: z.array(z.string().min(1)).default([]),
    denied_tools: z.array(z.string().min(1)).default([]),
  })
  .passthrough();

export type DotAgentsMcpServerPolicy = z.infer<typeof DotAgentsMcpServerPolicySchema>;

export const DotAgentsMcpServerSchema = z
  .object({
    transport: z.preprocess(normalizeMcpTransport, z.enum(McpTransport)).optional(),
    command: z.string().min(1).optional(),
    args: z.array(z.string()).optional(),
    url: z.string().min(1).optional(),
    env: z.record(z.string(), z.string()).optional(),
    headers: z.record(z.string(), z.string()).optional(),
    timeout_ms: z.number().int().positive().max(600_000).optional(),
    policy: DotAgentsMcpServerPolicySchema.optional(),
  })
  .passthrough();

export const DotAgentsMcpConfigSchema = z
  .object({
    version: z.number().int().positive().default(DOTAGENTS_MCP_SCHEMA_VERSION),
    servers: z.record(z.string(), DotAgentsMcpServerSchema).default({}),
  })
  .passthrough();

export type DotAgentsMcpServer = z.infer<typeof DotAgentsMcpServerSchema>;
export type DotAgentsMcpConfig = z.infer<typeof DotAgentsMcpConfigSchema>;

export function parseMcpYaml(source: string): DotAgentsMcpConfig {
  const trimmed = source.trim();
  if (!trimmed) return { version: DOTAGENTS_MCP_SCHEMA_VERSION, servers: {} };
  return DotAgentsMcpConfigSchema.parse(parseYamlObject(trimmed));
}

export function serializeMcpYaml(config: DotAgentsMcpConfig, existingSource?: string | null): string {
  const servers: Record<string, unknown> = {};
  for (const [slug, server] of Object.entries(config.servers ?? {})) {
    servers[slug] = omitDefaults(
      { ...server },
      {
        policy: { requires_approval: false, default_allow: true, allowed_tools: [], denied_tools: [] },
      },
    );
  }
  return serializeYamlObject(
    {
      version: config.version ?? DOTAGENTS_MCP_SCHEMA_VERSION,
      servers,
    },
    { existingSource },
  );
}

// biome-ignore-end lint/style/useNamingConvention: Portable DotAgents YAML schemas use snake_case field names.
