import { z } from 'zod';
import { omitDefaults, parseYamlObject, serializeYamlObject } from './dotagents-yaml.codec';

// biome-ignore-start lint/style/useNamingConvention: Portable DotAgents YAML schemas use snake_case field names.

export const DOTAGENTS_TOOL_SCHEMA_VERSION = 1 as const;

export const DotAgentsToolRunnerSchema = z.enum(['bun', 'node', 'python3', 'sh']);
export type DotAgentsToolRunner = z.infer<typeof DotAgentsToolRunnerSchema>;

export const DotAgentsToolContextGuardSchema = z
  .object({
    resolve_scope: z.boolean().default(true),
    correlate_work_slug: z.boolean().default(false),
    require_active_work: z.boolean().default(false),
  })
  .passthrough();

export type DotAgentsToolContextGuard = z.infer<typeof DotAgentsToolContextGuardSchema>;

export const DotAgentsToolOutputAggregationSchema = z
  .object({
    max_chars: z.number().int().positive().max(200_000).optional(),
    format: z.enum(['raw', 'structured_summary', 'json']).default('raw'),
  })
  .passthrough();

export type DotAgentsToolOutputAggregation = z.infer<typeof DotAgentsToolOutputAggregationSchema>;

export const DotAgentsToolPreValidationSchema = z
  .object({
    trim_strings: z.boolean().default(true),
    lowercase_fields: z.array(z.string().min(1)).default([]),
    uppercase_fields: z.array(z.string().min(1)).default([]),
    defaults: z.record(z.string(), z.unknown()).default({}),
  })
  .passthrough();

export type DotAgentsToolPreValidation = z.infer<typeof DotAgentsToolPreValidationSchema>;

/**
 * Schema for `.agents/skills/{skill-slug}/tool.yaml` adapting one or more scripts inside a
 * Agent skill directory as first-class discoverable tools without modifying `SKILL.md`.
 */
export const DotAgentsSkillToolSpecSchema = z
  .object({
    name: z.string().min(1),
    kind: z.enum(['skill_script', 'smart']).default('skill_script'),
    script: z.string().min(1).optional(),
    runner: DotAgentsToolRunnerSchema.default('bun'),
    description: z.string().min(1),
    tags: z.array(z.string().min(1)).default([]),
    requires_approval: z.boolean().default(false),
    env_file: z.string().min(1).default('.env'),
    env_example_file: z.string().min(1).default('.env.example'),
    timeout_ms: z.number().int().positive().max(600_000).optional(),
    parameters: z.record(z.string(), z.unknown()).default({ type: 'object', additionalProperties: false, properties: {} }),
    pre_validation: DotAgentsToolPreValidationSchema.optional(),
    context_guard: DotAgentsToolContextGuardSchema.optional(),
    output_aggregation: DotAgentsToolOutputAggregationSchema.optional(),
  })
  .passthrough();

export type DotAgentsSkillToolSpec = z.infer<typeof DotAgentsSkillToolSpecSchema>;

export const DotAgentsSkillToolFileSchema = z
  .object({
    version: z.number().int().positive().default(DOTAGENTS_TOOL_SCHEMA_VERSION),
    tool: DotAgentsSkillToolSpecSchema.optional(),
    tools: z.array(DotAgentsSkillToolSpecSchema).optional(),
  })
  .passthrough()
  .refine((val) => Boolean(val.tool || (val.tools && val.tools.length > 0)), {
    message: 'Skill tool.yaml must declare either `tool` or a non-empty `tools` list',
  });

export type DotAgentsSkillToolFile = z.infer<typeof DotAgentsSkillToolFileSchema>;

export function extractSkillToolSpecs(doc: DotAgentsSkillToolFile): DotAgentsSkillToolSpec[] {
  const list: DotAgentsSkillToolSpec[] = [];
  if (doc.tool) list.push(doc.tool);
  if (doc.tools?.length) list.push(...doc.tools);
  return list;
}

export function parseSkillToolYaml(source: string): DotAgentsSkillToolFile {
  return DotAgentsSkillToolFileSchema.parse(parseYamlObject(source));
}

export function serializeSkillToolYaml(doc: DotAgentsSkillToolFile, existingSource?: string | null): string {
  const payload: Record<string, unknown> = {
    version: doc.version ?? DOTAGENTS_TOOL_SCHEMA_VERSION,
  };
  if (doc.tools && doc.tools.length > 0) {
    payload.tools = doc.tools;
  } else if (doc.tool) {
    payload.tool = doc.tool;
  }
  return serializeYamlObject(payload, { existingSource });
}

/**
 * Schema for `.agents/tools/{pack-slug}/pack.yaml` — replaces SQLite `tool_groups` and
 * `custom_tool_pack` with portable, human-editable pack manifests in `~/.agents/tools/`
 * and `{project}/.agents/tools/`.
 */
export const DotAgentsToolPackSchema = z
  .object({
    schema: z.number().int().positive().default(DOTAGENTS_TOOL_SCHEMA_VERSION),
    name: z.string().min(1),
    slug: z.string().min(1).optional(),
    ref: z.string().min(1).optional(),
    description: z.string().default(''),
    icon: z.string().min(1).default('wrench'),
    version: z.string().default('1.0.0'),
    tags: z.array(z.string().min(1)).default([]),
    publisher: z.string().nullable().optional(),
    enabled: z.boolean().default(true),
    status: z.string().default('ready'),
    digest: z.string().nullable().optional(),
    source: z.record(z.string(), z.unknown()).optional(),
  })
  .passthrough();

export type DotAgentsToolPackDocument = z.infer<typeof DotAgentsToolPackSchema>;

const TOOL_PACK_MANAGED_KEYS = Object.keys(DotAgentsToolPackSchema.shape);

export function parseToolPackYaml(source: string): DotAgentsToolPackDocument {
  return DotAgentsToolPackSchema.parse(parseYamlObject(source));
}

export function serializeToolPackYaml(pack: DotAgentsToolPackDocument, existingSource?: string | null): string {
  const cleaned: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(pack)) {
    if (key.startsWith('x_lilka_')) continue;
    cleaned[key] = value;
  }
  const compact = omitDefaults(
    {
      ...cleaned,
      schema: pack.schema ?? DOTAGENTS_TOOL_SCHEMA_VERSION,
    },
    {
      description: '',
      icon: 'wrench',
      version: '1.0.0',
      tags: [],
      publisher: null,
      enabled: true,
      status: 'ready',
      digest: null,
    },
  );
  compact.schema = pack.schema ?? DOTAGENTS_TOOL_SCHEMA_VERSION;
  compact.name = pack.name;
  return serializeYamlObject(compact, { existingSource, managedKeys: TOOL_PACK_MANAGED_KEYS });
}

/**
 * Schema for `.agents/tools/{pack-slug}/{tool-slug}.yaml` (or standalone `.agents/tools/{tool-slug}.yaml`).
 * Uniformly describes builtin/native tools (`kind: builtin`, referencing a runtime `handler`),
 * smart tools, scripts, HTTP, composition, and MCP-backed tools.
 */
export const DotAgentsToolSchema = z
  .object({
    schema: z.number().int().positive().default(DOTAGENTS_TOOL_SCHEMA_VERSION),
    kind: z.enum(['builtin', 'smart', 'script', 'http', 'composition', 'mcp']).default('smart'),
    name: z.string().min(1),
    runtime_name: z.string().min(1).optional(),
    display_name: z.string().min(1).optional(),
    ref: z.string().min(1).optional(),
    pack: z.string().min(1).optional(),
    group: z.string().min(1).optional(),
    handler: z.string().min(1).optional(),
    description: z.string().min(1),
    tags: z.array(z.string().min(1)).default([]),
    version: z.string().default('1.0.0'),
    publisher: z.string().nullable().optional(),
    enabled: z.boolean().default(true),
    read_only: z.boolean().optional(),
    requires_approval: z.boolean().default(false),
    status: z.string().default('ready'),
    digest: z.string().nullable().optional(),
    parameters: z.record(z.string(), z.unknown()).optional(),
    input_schema: z.record(z.string(), z.unknown()).default({ type: 'object', properties: {} }),
    output_schema: z.record(z.string(), z.unknown()).nullable().optional(),
    pre_validation: DotAgentsToolPreValidationSchema.optional(),
    context_guard: DotAgentsToolContextGuardSchema.optional(),
    output_aggregation: DotAgentsToolOutputAggregationSchema.optional(),
    executor: z.record(z.string(), z.unknown()).optional(),
    permissions: z.record(z.string(), z.unknown()).optional(),
    compatibility: z.record(z.string(), z.unknown()).optional(),
    source: z.record(z.string(), z.unknown()).optional(),
  })
  .passthrough();

export type DotAgentsToolDocument = z.infer<typeof DotAgentsToolSchema>;

const TOOL_MANAGED_KEYS = Object.keys(DotAgentsToolSchema.shape);

export function resolveToolInputSchema(tool: DotAgentsToolDocument): Record<string, unknown> {
  return tool.parameters ?? tool.input_schema ?? { type: 'object', properties: {} };
}

export function parseToolYaml(source: string): DotAgentsToolDocument {
  const raw = DotAgentsToolSchema.parse(parseYamlObject(source));
  const resolvedPack = raw.pack ?? raw.group;
  return {
    ...raw,
    runtime_name: raw.runtime_name ?? raw.name,
    ...(resolvedPack ? { pack: resolvedPack, group: raw.group ?? resolvedPack } : {}),
    input_schema: raw.parameters ?? raw.input_schema ?? { type: 'object', properties: {} },
  };
}

export function serializeToolYaml(tool: DotAgentsToolDocument, existingSource?: string | null): string {
  const cleaned: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(tool)) {
    // Strictly forbid vendor-specific keys in portable `.agents/tools/*.yaml`
    if (key.startsWith('x_lilka_')) continue;
    cleaned[key] = value;
  }
  // Prefer `parameters` in YAML when writing human-friendly tool definitions, avoiding duplicate input_schema
  if (cleaned.parameters === undefined && cleaned.input_schema !== undefined) {
    cleaned.parameters = cleaned.input_schema;
  }
  delete cleaned.input_schema;
  if (cleaned.pack && cleaned.group === cleaned.pack) {
    delete cleaned.group;
  }

  const compact = omitDefaults(
    {
      ...cleaned,
      schema: tool.schema ?? DOTAGENTS_TOOL_SCHEMA_VERSION,
      runtime_name: tool.runtime_name ?? tool.name,
    },
    {
      kind: 'smart',
      tags: [],
      version: '1.0.0',
      publisher: null,
      enabled: true,
      requires_approval: false,
      status: 'ready',
      digest: null,
      output_schema: null,
    },
  );
  compact.schema = tool.schema ?? DOTAGENTS_TOOL_SCHEMA_VERSION;
  compact.name = tool.name;
  if (tool.runtime_name && tool.runtime_name !== tool.name) {
    compact.runtime_name = tool.runtime_name;
  } else {
    delete compact.runtime_name;
  }
  return serializeYamlObject(compact, { existingSource, managedKeys: TOOL_MANAGED_KEYS });
}

// biome-ignore-end lint/style/useNamingConvention: Portable DotAgents YAML schemas use snake_case field names.
