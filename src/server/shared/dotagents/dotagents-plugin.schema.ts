import { z } from 'zod';
import { DOTAGENTS_SCHEMA_VERSION } from './dotagents-schemas';
import { omitDefaults, parseYamlObject, serializeYamlObject } from './dotagents-yaml.codec';

// biome-ignore-start lint/style/useNamingConvention: Portable DotAgents YAML schemas use snake_case field names.

export const DotAgentsPluginComponentSchema = z
  .object({
    ref: z.string().min(1),
    kind: z.enum(['skill', 'mcp', 'agent', 'hook', 'command', 'action_surface', 'lsp', 'app', 'monitor', 'unknown']),
    name: z.string().min(1),
    description: z.string().default(''),
    source_path: z.string().nullable().optional(),
    compatibility: z.enum(['supported', 'unsupported', 'invalid']).default('supported'),
    required_secrets: z.array(z.string().min(1)).default([]),
  })
  .passthrough();

export type DotAgentsPluginComponent = z.infer<typeof DotAgentsPluginComponentSchema>;

export const DotAgentsPluginSchema = z
  .object({
    schema: z.number().int().positive().default(DOTAGENTS_SCHEMA_VERSION),
    name: z.string().min(1),
    description: z.string().default(''),
    format: z.enum(['codex', 'claude']).default('codex'),
    version: z.string().min(1),
    digest: z.string().nullable().optional(),
    provenance: z.string().default('local-import'),
    license: z.string().nullable().optional(),
    manifest_path: z.string().nullable().optional(),
    components: z.array(DotAgentsPluginComponentSchema).default([]),
    updated_at: z.string().min(1).optional(),
  })
  .passthrough();

export type DotAgentsPluginDocument = z.infer<typeof DotAgentsPluginSchema>;

const PLUGIN_COMPONENT_DEFAULTS: Record<string, unknown> = {
  description: '',
  source_path: null,
  compatibility: 'supported',
  required_secrets: [],
};

const PLUGIN_DEFAULTS: Record<string, unknown> = {
  description: '',
  format: 'codex',
  digest: null,
  provenance: 'local-import',
  license: null,
  manifest_path: null,
  components: [],
};

const PLUGIN_MANAGED_KEYS = [
  'schema',
  'name',
  'description',
  'format',
  'version',
  'digest',
  'provenance',
  'license',
  'manifest_path',
  'components',
  'updated_at',
] as const;

export function parsePluginYaml(source: string): DotAgentsPluginDocument {
  return DotAgentsPluginSchema.parse(parseYamlObject(source));
}

export function serializePluginYaml(doc: DotAgentsPluginDocument, existingSource?: string | null): string {
  const compactedComponents = (doc.components ?? []).map((component) => omitDefaults({ ...component }, PLUGIN_COMPONENT_DEFAULTS));
  const compact = omitDefaults(
    {
      ...doc,
      schema: doc.schema ?? DOTAGENTS_SCHEMA_VERSION,
      components: compactedComponents,
    },
    PLUGIN_DEFAULTS,
  );
  compact.schema = doc.schema ?? DOTAGENTS_SCHEMA_VERSION;
  compact.name = doc.name;
  compact.version = doc.version;
  return serializeYamlObject(compact, {
    existingSource,
    managedKeys: PLUGIN_MANAGED_KEYS,
  });
}

// biome-ignore-end lint/style/useNamingConvention: Portable DotAgents YAML schemas use snake_case field names.
