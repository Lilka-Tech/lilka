import { z } from 'zod';
import { parseYamlObject, serializeYamlObject } from './dotagents-yaml.codec';

// biome-ignore-start lint/style/useNamingConvention: Portable DotAgents YAML schemas use snake_case field names.

export const DOTAGENTS_MEMORY_SCHEMA_VERSION = 1 as const;

/** Scope names shared by memory policy and hook resolution. */
export const DotAgentsMemoryScopeSchema = z.enum(['subproject', 'project', 'user']);
export type DotAgentsMemoryScope = z.infer<typeof DotAgentsMemoryScopeSchema>;

export const DOTAGENTS_DEFAULT_TECHNICAL_PRECEDENCE = ['subproject', 'project', 'user'] as const;
export const DOTAGENTS_DEFAULT_COMMUNICATION_PRECEDENCE = ['user', 'project', 'subproject'] as const;

// ---------------------------------------------------------------------------
// memories/config.yaml
// ---------------------------------------------------------------------------

export const MemoryPrecedenceSchema = z
  .object({
    technical: z
      .array(DotAgentsMemoryScopeSchema)
      .min(1)
      .default([...DOTAGENTS_DEFAULT_TECHNICAL_PRECEDENCE]),
    communication: z
      .array(DotAgentsMemoryScopeSchema)
      .min(1)
      .default([...DOTAGENTS_DEFAULT_COMMUNICATION_PRECEDENCE]),
  })
  .passthrough();

export const MemoryWorkConfigSchema = z
  .object({
    enforce_artifacts: z.boolean().default(false),
    history_max_bytes: z.number().int().min(1024).max(10_000_000).default(32_768),
    cleanup_on_complete: z.enum(['keep', 'archive', 'ignore']).default('keep'),
  })
  .passthrough();

export const MemoryConsolidationConfigSchema = z
  .object({
    trigger: z.enum(['on_fact', 'threshold', 'hybrid', 'manual']).default('hybrid'),
    pending_facts_threshold: z.number().int().min(1).max(10_000).default(15),
    idle_timeout_minutes: z.number().int().min(1).max(10_080).default(10),
  })
  .passthrough();

export const MemoryRetentionConfigSchema = z
  .object({
    auto_prune_consolidated: z.boolean().default(true),
    retention_days: z.number().int().min(0).max(3650).default(7),
    chronicle_period: z.enum(['daily', 'weekly', 'monthly']).default('weekly'),
  })
  .passthrough();

export const MemoryPolicyConfigSchema = z
  .object({
    version: z.literal(DOTAGENTS_MEMORY_SCHEMA_VERSION).default(DOTAGENTS_MEMORY_SCHEMA_VERSION),
    precedence: MemoryPrecedenceSchema.prefault({}),
    work: MemoryWorkConfigSchema.prefault({}),
    consolidation: MemoryConsolidationConfigSchema.prefault({}),
    retention: MemoryRetentionConfigSchema.prefault({}),
  })
  .passthrough();

export type MemoryPolicyConfig = z.infer<typeof MemoryPolicyConfigSchema>;

export const DEFAULT_MEMORY_POLICY_CONFIG: MemoryPolicyConfig = MemoryPolicyConfigSchema.parse({});

export function parseMemoryPolicyConfig(source: string | null | undefined): MemoryPolicyConfig {
  if (!source?.trim()) return MemoryPolicyConfigSchema.parse({});
  return MemoryPolicyConfigSchema.parse(parseYamlObject(source) ?? {});
}

export function serializeMemoryPolicyConfig(config: MemoryPolicyConfig): string {
  return serializeYamlObject(MemoryPolicyConfigSchema.parse(config));
}

// ---------------------------------------------------------------------------
// hooks/memory.yaml
// ---------------------------------------------------------------------------

/** Declarative lifecycle names used by the DotAgents memory hooks contract. */
export const DotAgentsMemoryHookEventSchema = z.enum(['SessionStart', 'PreToolUse', 'PreCompact', 'Compact', 'SessionReset', 'Stop']);
export type DotAgentsMemoryHookEvent = z.infer<typeof DotAgentsMemoryHookEventSchema>;

/** Maps the portable lifecycle names to Lilka's internal hook events. */
export const DOTAGENTS_MEMORY_HOOK_EVENT_ALIASES: Record<DotAgentsMemoryHookEvent, string> = {
  SessionStart: 'session_start',
  PreToolUse: 'tool_calling_before',
  PreCompact: 'context_compression_before',
  Compact: 'context_compression_after',
  SessionReset: 'session_reset',
  Stop: 'agent_message_after',
};

export const DotAgentsMemoryHookActionSchema = z.enum([
  'inject_hierarchy',
  'enforce_glob_read',
  'enforce_work_artifacts',
  'validate_env_drift',
  'clear_session_read_cache',
  'update_work_history',
  'run_agent_task',
]);
export type DotAgentsMemoryHookAction = z.infer<typeof DotAgentsMemoryHookActionSchema>;

export const DotAgentsMemoryHookDefinitionSchema = z
  .object({
    id: z.string().trim().min(1).max(128),
    action: DotAgentsMemoryHookActionSchema,
    enabled: z.boolean().default(true),
    async: z.boolean().default(false),
    match_tools: z.array(z.string().trim().min(1)).max(128).optional(),
    targets: z.array(z.string().trim().min(1)).max(128).optional(),
    resolution_order: z.array(DotAgentsMemoryScopeSchema).min(1).optional(),
    when: z.string().trim().min(1).max(2_000).optional(),
    model_tier: z.enum(['default', 'system1', 'reasoning']).optional(),
    prompt_ref: z.string().trim().min(1).max(512).optional(),
    outputs: z.record(z.string(), z.string()).optional(),
    env: z.record(z.string(), z.string()).optional(),
    max_bytes_from: z.string().trim().min(1).max(512).optional(),
  })
  .passthrough();

export type DotAgentsMemoryHookDefinition = z.infer<typeof DotAgentsMemoryHookDefinitionSchema>;

export const DotAgentsMemoryHooksFileSchema = z
  .object({
    version: z.literal(DOTAGENTS_MEMORY_SCHEMA_VERSION).default(DOTAGENTS_MEMORY_SCHEMA_VERSION),
    hooks: z.partialRecord(DotAgentsMemoryHookEventSchema, z.array(DotAgentsMemoryHookDefinitionSchema)).default({}),
  })
  .passthrough();

export type DotAgentsMemoryHooksFile = z.infer<typeof DotAgentsMemoryHooksFileSchema>;

export function parseMemoryHooksFile(source: string | null | undefined): DotAgentsMemoryHooksFile {
  if (!source?.trim()) return DotAgentsMemoryHooksFileSchema.parse({});
  return DotAgentsMemoryHooksFileSchema.parse(parseYamlObject(source) ?? {});
}

export function serializeMemoryHooksFile(file: DotAgentsMemoryHooksFile): string {
  return serializeYamlObject(DotAgentsMemoryHooksFileSchema.parse(file));
}

/** Merges hook files by hook id; later scopes override earlier ones. */
export function mergeMemoryHooksFiles(files: DotAgentsMemoryHooksFile[]): DotAgentsMemoryHooksFile {
  const merged: DotAgentsMemoryHooksFile = { version: DOTAGENTS_MEMORY_SCHEMA_VERSION, hooks: {} };
  for (const file of files) {
    for (const [event, definitions] of Object.entries(file.hooks) as [DotAgentsMemoryHookEvent, DotAgentsMemoryHookDefinition[]][]) {
      const byId = new Map((merged.hooks[event] ?? []).map((definition) => [definition.id, definition]));
      for (const definition of definitions) byId.set(definition.id, definition);
      merged.hooks[event] = [...byId.values()];
    }
  }
  return merged;
}

// ---------------------------------------------------------------------------
// Consolidation checkpoint
// ---------------------------------------------------------------------------

const CONSOLIDATED_UNTIL_PATTERN = /<!--\s*(?:dotagents:)?consolidated-until:\s*(\d{2}:\d{2}:\d{2})\s*-->/;

export function parseConsolidatedUntil(source: string): string | null {
  return CONSOLIDATED_UNTIL_PATTERN.exec(source)?.[1] ?? null;
}

export function withConsolidatedUntil(source: string, time: string): string {
  const marker = `<!-- consolidated-until: ${time} -->`;
  if (CONSOLIDATED_UNTIL_PATTERN.test(source)) return source.replace(CONSOLIDATED_UNTIL_PATTERN, marker);
  return `${source.replace(/\s*$/, '')}\n${marker}\n`;
}

// ---------------------------------------------------------------------------
// Fact lines: `- [HH:MM:SS] fact` or `[HH:MM:SS] fact`
// ---------------------------------------------------------------------------

const FACT_LINE_PATTERN = /^(?:-\s*)?\[(\d{2}:\d{2}:\d{2})\]\s+(.+)$/;

export interface ParsedFactLine {
  time: string;
  text: string;
}

export function parseFactLines(source: string): ParsedFactLine[] {
  const facts: ParsedFactLine[] = [];
  for (const line of source.split(/\r?\n/)) {
    const match = FACT_LINE_PATTERN.exec(line.trim());
    if (match) facts.push({ time: match[1], text: match[2] });
  }
  return facts;
}

export function formatFactLine(time: string, text: string): string {
  return `[${time}] ${text.replace(/\s+/g, ' ').trim()}`;
}

// biome-ignore-end lint/style/useNamingConvention: Portable DotAgents YAML schemas use snake_case field names.
