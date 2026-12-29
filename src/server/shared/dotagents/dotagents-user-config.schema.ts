import { z } from 'zod';
import { VaultProvidersUserConfigSchema } from '@/shared/vault-providers/vault-provider-config.schema';
import { parseYamlObject, serializeYamlObject } from './dotagents-yaml.codec';

// biome-ignore-start lint/style/useNamingConvention: Portable DotAgents YAML schemas use snake_case field names.

export const DOTAGENTS_USER_CONFIG_VERSION = 1 as const;

export const ModelTierSchema = z.enum(['default', 'system1', 'reasoning']);
export type ModelTier = z.infer<typeof ModelTierSchema>;

export const ModelTierMappingSchema = z
  .object({
    default: z.string().trim().min(1).optional(),
    system1: z.string().trim().min(1).optional(),
    reasoning: z.string().trim().min(1).optional(),
  })
  .passthrough();

export const UserProviderConfigSchema = z
  .object({
    id: z.string().trim().min(1).max(128),
    name: z.string().trim().min(1).max(200).optional(),
    base_url: z.string().trim().min(1).max(2_000).optional(),
    api_key: z.string().trim().max(2_000).optional(),
    models: z.array(z.string().trim().min(1)).max(2_000).default([]),
    default_model: z.string().trim().min(1).optional(),
  })
  .passthrough();

export type UserProviderConfig = z.infer<typeof UserProviderConfigSchema>;

export const UserAgentsConfigSchema = z
  .object({
    version: z.literal(DOTAGENTS_USER_CONFIG_VERSION).default(DOTAGENTS_USER_CONFIG_VERSION),
    providers: z.array(UserProviderConfigSchema).max(256).default([]),
    tiers: ModelTierMappingSchema.default({}),
    policies: z.record(z.string(), z.unknown()).optional(),
    vault_providers: VaultProvidersUserConfigSchema.optional(),
  })
  .passthrough();

export type UserAgentsConfig = z.infer<typeof UserAgentsConfigSchema>;

export function parseUserAgentsConfig(source: string | null | undefined): UserAgentsConfig {
  if (!source?.trim()) return UserAgentsConfigSchema.parse({});
  return UserAgentsConfigSchema.parse(parseYamlObject(source) ?? {});
}

export function serializeUserAgentsConfig(config: UserAgentsConfig): string {
  return serializeYamlObject(UserAgentsConfigSchema.parse(config));
}

// ---------------------------------------------------------------------------
// projects.yaml
// ---------------------------------------------------------------------------

export const ProjectsCatalogEntrySchema = z
  .object({
    id: z.string().trim().min(1).max(128).optional(),
    name: z.string().trim().min(1).max(200),
    path: z.string().trim().min(1).max(4_096),
    subprojects: z.array(z.string().trim().min(1)).max(256).default([]),
  })
  .passthrough();

export type ProjectsCatalogEntry = z.infer<typeof ProjectsCatalogEntrySchema>;

export const ProjectsCatalogSchema = z
  .object({
    version: z.literal(1).default(1),
    projects: z.array(ProjectsCatalogEntrySchema).max(1_000).default([]),
  })
  .passthrough();

export type ProjectsCatalog = z.infer<typeof ProjectsCatalogSchema>;

export function parseProjectsCatalog(source: string | null | undefined): ProjectsCatalog {
  if (!source?.trim()) return ProjectsCatalogSchema.parse({});
  return ProjectsCatalogSchema.parse(parseYamlObject(source) ?? {});
}

export function serializeProjectsCatalog(catalog: ProjectsCatalog): string {
  return serializeYamlObject(ProjectsCatalogSchema.parse(catalog));
}

// ---------------------------------------------------------------------------
// .env handling
// ---------------------------------------------------------------------------

const ENV_REFERENCE = /\$\{([A-Za-z_][A-Za-z0-9_]*)\}/g;

export function envReferences(value: string | undefined | null): string[] {
  if (!value) return [];
  const found = new Set<string>();
  for (const match of value.matchAll(ENV_REFERENCE)) found.add(match[1]);
  return [...found];
}

/** Resolves `${VAR}` references from the user env map; unknown references become empty. */
export function resolveEnvValue(value: string | undefined | null, env: Map<string, string>): string | undefined {
  if (!value) return undefined;
  return value.replace(ENV_REFERENCE, (_, name: string) => env.get(name) ?? '');
}

export function parseEnvFile(source: string): Map<string, string> {
  const values = new Map<string, string>();
  for (const line of source.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const normalized = trimmed.startsWith('export ') ? trimmed.slice('export '.length).trim() : trimmed;
    const separator = normalized.indexOf('=');
    if (separator <= 0) continue;
    const key = normalized.slice(0, separator).trim();
    if (!key) continue;
    let value = normalized.slice(separator + 1).trim();
    if (value.startsWith('"') && value.endsWith('"') && value.length >= 2) {
      try {
        const parsed = JSON.parse(value);
        value = typeof parsed === 'string' ? parsed : value.slice(1, -1);
      } catch {
        value = value.slice(1, -1);
      }
    } else if (value.startsWith("'") && value.endsWith("'") && value.length >= 2) {
      value = value.slice(1, -1);
    }
    values.set(key, value);
  }
  return values;
}

/** Upserts keys in place, preserving comments and unrelated lines. */
export function upsertEnvFile(source: string, entries: Record<string, string>): string {
  const remaining = new Map(Object.entries(entries));
  const lines = source ? source.split(/\r?\n/) : [];
  const next = lines.map((line) => {
    const match = /^(\s*(?:export\s+)?)([^=\r\n#]+?)(\s*)=/.exec(line);
    if (!match) return line;
    const key = match[2].trim();
    if (!remaining.has(key)) return line;
    const value = remaining.get(key) ?? '';
    remaining.delete(key);
    return `${match[1]}${key}=${quoteEnvValue(value)}`;
  });
  let output = next.join('\n').replace(/\s*$/, '');
  for (const [key, value] of remaining) output += `${output ? '\n' : ''}${key}=${quoteEnvValue(value)}`;
  return output ? `${output}\n` : '';
}

export function removeEnvKeys(source: string, keys: string[]): string {
  const removed = new Set(keys);
  const filtered = source
    .split(/\r?\n/)
    .filter((line) => {
      const match = /^\s*(?:export\s+)?([^=\r\n#]+?)\s*=/.exec(line);
      return !match || !removed.has(match[1].trim());
    })
    .join('\n')
    .replace(/\s*$/, '');
  return filtered ? `${filtered}\n` : '';
}

export function envExampleFrom(source: string): string {
  return `${source
    .split(/\r?\n/)
    .map((line) => {
      const match = /^(\s*)([A-Za-z_][A-Za-z0-9_]*)(\s*)=/.exec(line);
      return match ? `${match[1]}${match[2]}${match[3]}=` : line;
    })
    .join('\n')
    .replace(/\s*$/, '')}\n`;
}

function quoteEnvValue(value: string): string {
  if (/^[A-Za-z0-9_./:@%+-]*$/.test(value)) return value;
  return JSON.stringify(value);
}

// biome-ignore-end lint/style/useNamingConvention: Portable DotAgents YAML schemas use snake_case field names.
