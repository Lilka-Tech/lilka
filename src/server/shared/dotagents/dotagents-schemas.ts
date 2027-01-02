import { z } from 'zod';
import { STEP_KINDS } from '@/server/shared/constants/step-kind.constants';
import { AgentCapabilityMode } from '@/server/shared/enums/agents/agent-capability-mode.enum';
import { AgentCognitiveKind } from '@/server/shared/enums/agents/agent-cognitive-kind.enum';
import { AgentContextStrategy } from '@/server/shared/enums/agents/agent-context-strategy.enum';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import { ToolExecutionMode } from '@/server/shared/enums/agents/tool-execution-mode.enum';
import { OutputFormat } from '@/server/shared/enums/system/output-format.enum';
import { TriggerType } from '@/server/shared/enums/workflows/trigger-type.enum';
import { HookConditionSchema, HookEventNameSchema } from '@/server/shared/hooks/hook-contracts';
import { StepStationConfigSchema } from '@/server/shared/schemas/station-config.schema';
import type { StepStationConfig } from '@/server/shared/types/agency.type';
import { AgentCapabilityModelsSchema, normalizeAgentCapabilityModels } from '@/shared/models/capability-defaults.schema';
import { omitDefaults, parseFrontmatterMarkdown, parseYamlObject, serializeFrontmatterMarkdown, serializeYamlObject } from './dotagents-yaml.codec';

// biome-ignore-start lint/style/useNamingConvention: Portable DotAgents YAML schemas use snake_case field names.

export const DOTAGENTS_SCHEMA_VERSION = 1 as const;

// ---------------------------------------------------------------------------
// 1. Model & ACP Portable Backend References
// ---------------------------------------------------------------------------

export const DotAgentsBackendObjectSchema = z.union([
  z
    .object({
      provider: z.string().min(1),
      model: z.string().min(1),
      options: z.record(z.string(), z.unknown()).optional(),
    })
    .passthrough(),
  z
    .object({
      acp: z.string().min(1),
      options: z.record(z.string(), z.unknown()).optional(),
    })
    .passthrough(),
]);

export const DotAgentsBackendEntrySchema = z.union([z.string().min(1), DotAgentsBackendObjectSchema]);
export type DotAgentsBackendEntry = z.infer<typeof DotAgentsBackendEntrySchema>;

export type ParsedDotAgentsBackend =
  | { kind: 'model'; provider: string; model: string; options?: Record<string, unknown> }
  | { kind: 'acp'; acp: string; options?: Record<string, unknown> };

export function parseDotAgentsBackendEntry(entry: DotAgentsBackendEntry): ParsedDotAgentsBackend {
  if (typeof entry === 'string') {
    const trimmed = entry.trim();
    if (trimmed.startsWith('acp/')) {
      return { kind: 'acp', acp: trimmed.slice(4) };
    }
    const slash = trimmed.indexOf('/');
    if (slash > 0 && slash < trimmed.length - 1) {
      return { kind: 'model', provider: trimmed.slice(0, slash), model: trimmed.slice(slash + 1) };
    }
    return { kind: 'model', provider: 'default', model: trimmed };
  }
  if ('acp' in entry && typeof entry.acp === 'string') {
    return { kind: 'acp', acp: entry.acp, ...(entry.options ? { options: entry.options } : {}) };
  }
  return {
    kind: 'model',
    provider: String(entry.provider ?? 'default'),
    model: String(entry.model ?? ''),
    ...(entry.options ? { options: entry.options } : {}),
  };
}

export function formatDotAgentsBackendEntry(backend: ParsedDotAgentsBackend): DotAgentsBackendEntry {
  if (backend.kind === 'acp') {
    if (backend.options && Object.keys(backend.options).length > 0) {
      return { acp: backend.acp, options: backend.options };
    }
    return `acp/${backend.acp}`;
  }
  if (backend.options && Object.keys(backend.options).length > 0) {
    return { provider: backend.provider, model: backend.model, options: backend.options };
  }
  return `${backend.provider}/${backend.model}`;
}

// ---------------------------------------------------------------------------
// 2. Shared Permission Policy Schema (Agents, Agencies, Steps)
// ---------------------------------------------------------------------------

export const DotAgentsAllowDenySchema = z
  .object({
    allow: z.array(z.string().min(1)).default([]),
    deny: z.array(z.string().min(1)).default([]),
  })
  .passthrough();

export const DotAgentsPermissionPolicySchema = z
  .object({
    tools: DotAgentsAllowDenySchema.optional(),
    skills: DotAgentsAllowDenySchema.optional(),
    mcps: DotAgentsAllowDenySchema.optional(),
  })
  .passthrough();

export type DotAgentsPermissionPolicy = z.infer<typeof DotAgentsPermissionPolicySchema>;

// ---------------------------------------------------------------------------
// 3. AGENT.md (Agent definition, capability access, advisors, I/O)
// ---------------------------------------------------------------------------

export const DotAgentsAdvisorGrantSchema = z
  .object({
    agent: z.string().min(1),
    control: z.enum(['consult', 'transfer']).default('consult'),
    purpose: z.string().max(2_000).optional(),
    input_description: z.string().max(2_000).optional(),
    expected_output: z.string().max(2_000).optional(),
    context: z
      .object({
        max_chars: z.number().int().min(0).max(100_000).default(12_000),
        include_memory: z.boolean().default(false),
        include_knowledge: z.boolean().default(false),
      })
      .passthrough()
      .optional(),
    permissions: z
      .object({
        tools: z.array(z.string().min(1)).default([]),
      })
      .passthrough()
      .optional(),
    limits: z
      .object({
        max_calls: z.number().int().min(1).max(20).default(1),
        max_depth: z.number().int().min(1).max(8).default(3),
        timeout_ms: z.number().int().min(100).max(300_000).default(60_000),
        max_output_tokens: z.number().int().min(64).max(32_768).default(2_048),
      })
      .passthrough()
      .optional(),
  })
  .passthrough();

export const DotAgentsDefaultResponseSchema = z
  .object({
    id: z.string().min(1).max(128),
    label: z.string().min(1).max(120),
    text: z.string().min(1).max(4_000),
  })
  .passthrough();

export const DotAgentsAgentHooksByEventSchema = z.partialRecord(HookEventNameSchema, z.string().min(1).nullable()).optional();

export type DotAgentsAgentHooksByEvent = z.infer<typeof DotAgentsAgentHooksByEventSchema>;

export const DotAgentsAgentFrontmatterSchema = z
  .object({
    schema: z.number().int().positive().default(DOTAGENTS_SCHEMA_VERSION),
    name: z.string().min(1),
    description: z.string().default(''),
    type: z.enum(AgentType).default(AgentType.INTERNAL),
    cognitive_kind: z.enum(AgentCognitiveKind).optional(),
    exploration: z.record(z.string(), z.unknown()).nullable().optional(),
    model: DotAgentsBackendEntrySchema.optional(),
    models: z.array(DotAgentsBackendEntrySchema).optional(),
    support_model: DotAgentsBackendEntrySchema.optional(),
    capability_models: AgentCapabilityModelsSchema.optional(),
    hook_pack: z.string().min(1).nullable().optional(),
    hooks: DotAgentsAgentHooksByEventSchema,
    acp_command: z.string().nullable().optional(),
    acp_args: z.array(z.string()).nullable().optional(),
    acp_options: z.record(z.string(), z.unknown()).nullable().optional(),
    parameters: z
      .object({
        temperature: z.number().nullable().optional(),
        top_p: z.number().nullable().optional(),
        presence_penalty: z.number().nullable().optional(),
        frequency_penalty: z.number().nullable().optional(),
        reasoning_effort: z.number().min(0).max(1).nullable().optional(),
      })
      .passthrough()
      .optional(),
    context: z
      .object({
        strategy: z.enum(AgentContextStrategy).default(AgentContextStrategy.SLIDING_WINDOW),
        inject_skill_markdown: z.boolean().default(true),
        inject_project_memory: z.boolean().default(true),
        inject_user_memory: z.boolean().default(true),
        inject_knowledge: z.boolean().default(true),
        generative_ui: z.boolean().default(true),
      })
      .passthrough()
      .optional(),
    capabilities: z
      .object({
        tools: z
          .object({
            mode: z.enum(AgentCapabilityMode).default(AgentCapabilityMode.DISCOVERY),
            execution: z.enum(ToolExecutionMode).default(ToolExecutionMode.SYNC),
            allow: z.array(z.string().min(1)).default([]),
            deny: z.array(z.string().min(1)).default([]),
          })
          .passthrough()
          .optional(),
        skills: z
          .object({
            mode: z.enum(AgentCapabilityMode).default(AgentCapabilityMode.DISCOVERY),
            allow: z.array(z.string().min(1)).default([]),
            deny: z.array(z.string().min(1)).default([]),
          })
          .passthrough()
          .optional(),
        mcps: z
          .object({
            mode: z.enum(AgentCapabilityMode).default(AgentCapabilityMode.DISCOVERY),
            allow: z.array(z.string().min(1)).default([]),
            deny: z.array(z.string().min(1)).default([]),
          })
          .passthrough()
          .optional(),
        advisors: z.array(DotAgentsAdvisorGrantSchema).default([]),
        knowledge: z.array(z.string().min(1)).default([]),
      })
      .passthrough()
      .optional(),
    default_responses: z.array(DotAgentsDefaultResponseSchema).max(16).default([]),
    io_profile: z.union([z.string().min(1), z.record(z.string(), z.unknown()), z.null()]).optional(),
  })
  .passthrough();

export type DotAgentsAgentFrontmatter = z.infer<typeof DotAgentsAgentFrontmatterSchema>;

export interface DotAgentsAgentDocument {
  frontmatter: DotAgentsAgentFrontmatter;
  systemPrompt: string;
}

const AGENT_DEFAULTS: Record<string, unknown> = {
  description: '',
  type: AgentType.INTERNAL,
  cognitive_kind: AgentCognitiveKind.SYSTEM_2,
  exploration: null,
  acp_command: null,
  acp_args: null,
  acp_options: null,
  parameters: {
    temperature: null,
    top_p: null,
    presence_penalty: null,
    frequency_penalty: null,
    reasoning_effort: null,
  },
  context: {
    strategy: AgentContextStrategy.SLIDING_WINDOW,
    inject_skill_markdown: true,
    inject_project_memory: true,
    inject_user_memory: true,
    inject_knowledge: true,
    generative_ui: true,
  },
  capabilities: {
    tools: { mode: AgentCapabilityMode.DISCOVERY, execution: ToolExecutionMode.SYNC, allow: [], deny: [] },
    skills: { mode: AgentCapabilityMode.DISCOVERY, allow: [], deny: [] },
    mcps: { mode: AgentCapabilityMode.DISCOVERY, allow: [], deny: [] },
    advisors: [],
    knowledge: [],
  },
  default_responses: [],
  io_profile: null,
};

const AGENT_MANAGED_KEYS = [
  'schema',
  'name',
  'description',
  'type',
  'cognitive_kind',
  'exploration',
  'model',
  'models',
  'support_model',
  'capability_models',
  'hook_pack',
  'hooks',
  'acp_command',
  'acp_args',
  'acp_options',
  'parameters',
  'context',
  'capabilities',
  'default_responses',
  'io_profile',
] as const;

function backendEntryToModelRef(entry: unknown): string | undefined {
  if (typeof entry === 'string') {
    const trimmed = entry.trim();
    return trimmed || undefined;
  }
  if (entry && typeof entry === 'object' && 'provider' in entry && 'model' in entry) {
    const record = entry as { provider?: unknown; model?: unknown };
    if (typeof record.provider === 'string' && typeof record.model === 'string') {
      return `${record.provider}/${record.model}`;
    }
  }
  return undefined;
}

export function parseAgentMarkdown(source: string): DotAgentsAgentDocument {
  const { frontmatter, body } = parseFrontmatterMarkdown(source);
  const parsed = DotAgentsAgentFrontmatterSchema.parse(frontmatter);
  const supportRef = backendEntryToModelRef(parsed.support_model);
  const mergedCapabilityModels = normalizeAgentCapabilityModels({
    ...(parsed.capability_models ?? {}),
    ...(supportRef && !parsed.capability_models?.support ? { support: supportRef } : {}),
  });
  const syncedSupportModel = parsed.support_model ?? mergedCapabilityModels?.support;
  return {
    frontmatter: {
      ...parsed,
      ...(syncedSupportModel ? { support_model: syncedSupportModel } : {}),
      ...(mergedCapabilityModels ? { capability_models: mergedCapabilityModels } : {}),
    },
    systemPrompt: body,
  };
}

export function serializeAgentMarkdown(doc: DotAgentsAgentDocument, existingSource?: string | null): string {
  const { model, models, capability_models: rawCapabilityModels, support_model: rawSupportModel, ...rest } = doc.frontmatter;
  const normalizedBackends = models && models.length > 0 ? models : model ? [model] : [];
  const supportRef = backendEntryToModelRef(rawSupportModel);
  const normalizedCapabilityModels = normalizeAgentCapabilityModels({
    ...(rawCapabilityModels ?? {}),
    ...(supportRef && !rawCapabilityModels?.support ? { support: supportRef } : {}),
  });
  const supportModel = rawSupportModel ?? normalizedCapabilityModels?.support;
  const payload: Record<string, unknown> = {
    ...rest,
    schema: doc.frontmatter.schema ?? DOTAGENTS_SCHEMA_VERSION,
    ...(normalizedBackends.length === 1 ? { model: normalizedBackends[0] } : normalizedBackends.length > 1 ? { models: normalizedBackends } : {}),
    ...(supportModel ? { support_model: supportModel } : {}),
    ...(normalizedCapabilityModels ? { capability_models: normalizedCapabilityModels } : {}),
  };
  const compact = omitDefaults(payload, AGENT_DEFAULTS);
  compact.schema = payload.schema;
  compact.name = doc.frontmatter.name;
  return serializeFrontmatterMarkdown(compact, doc.systemPrompt, {
    existingSource,
    managedKeys: AGENT_MANAGED_KEYS,
  });
}

// ---------------------------------------------------------------------------
// 4. agency.yaml (Agency definition, participants/roles, steps, permission slices)
// ---------------------------------------------------------------------------

export const DotAgentsAgencyParticipantSchema = z
  .object({
    agent: z.string().min(1),
    role: z.string().min(1).optional(),
    order: z.number().int().nonnegative().optional(),
    permissions: DotAgentsPermissionPolicySchema.optional(),
  })
  .passthrough();

export type DotAgentsAgencyParticipant = z.infer<typeof DotAgentsAgencyParticipantSchema>;

export interface DotAgentsStep {
  id: string;
  name: string;
  kind?: (typeof STEP_KINDS)[number];
  agent?: string | null;
  sub_agency?: string | null;
  next?: string[];
  max_retries?: number;
  station_config?: StepStationConfig | null;
  max_reexecutions?: number | null;
  curation_stage?: string | null;
  description?: string | null;
  instructions_file?: string | null;
  permissions?: DotAgentsPermissionPolicy | null;
  parallel_children?: DotAgentsStep[];
  [key: string]: unknown;
}

export const DotAgentsStepSchema: z.ZodType<DotAgentsStep> = z.lazy(() =>
  z
    .object({
      id: z.string().min(1),
      name: z.string().min(1),
      kind: z.enum(STEP_KINDS).default('normal'),
      agent: z.string().min(1).nullable().optional(),
      sub_agency: z.string().min(1).nullable().optional(),
      next: z.array(z.string().min(1)).default([]),
      max_retries: z.number().int().min(0).default(3),
      station_config: StepStationConfigSchema.nullable().optional(),
      max_reexecutions: z.number().int().min(0).nullable().optional(),
      curation_stage: z.string().nullable().optional(),
      description: z.string().nullable().optional(),
      instructions_file: z.string().min(1).nullable().optional(),
      permissions: DotAgentsPermissionPolicySchema.nullable().optional(),
      parallel_children: z.array(DotAgentsStepSchema).optional(),
    })
    .passthrough(),
);

export const DotAgentsAgencySchema = z
  .object({
    schema: z.number().int().positive().default(DOTAGENTS_SCHEMA_VERSION),
    name: z.string().min(1),
    description: z.string().default(''),
    entry: z.string().min(1).nullable().optional(),
    parent_agency: z.string().min(1).nullable().optional(),
    cloud_enabled: z.boolean().default(true),
    instructions_file: z.string().min(1).nullable().optional(),
    output: z
      .object({
        format: z.enum(OutputFormat).default(OutputFormat.MD),
        path: z.string().nullable().optional(),
      })
      .passthrough()
      .optional(),
    permissions: DotAgentsPermissionPolicySchema.nullable().optional(),
    participants: z.array(DotAgentsAgencyParticipantSchema).default([]),
    steps: z.array(DotAgentsStepSchema).default([]),
  })
  .passthrough();

export type DotAgentsAgencyDocument = z.infer<typeof DotAgentsAgencySchema>;

const STEP_DEFAULTS: Record<string, unknown> = {
  kind: 'normal',
  agent: null,
  sub_agency: null,
  max_retries: 3,
  max_reexecutions: null,
  curation_stage: null,
  description: null,
  instructions_file: null,
  permissions: null,
};

function pruneStep(step: DotAgentsStep): Record<string, unknown> {
  const { parallel_children, station_config, ...rest } = step;
  const pruned = omitDefaults(rest, STEP_DEFAULTS);
  pruned.id = step.id;
  pruned.name = step.name;
  if (step.next !== undefined) pruned.next = step.next;
  // Empty allowlists are explicit restrictions, not omitted defaults.
  if (station_config !== undefined) pruned.station_config = station_config;
  if (parallel_children && parallel_children.length > 0) {
    pruned.parallel_children = parallel_children.map(pruneStep);
  }
  return pruned;
}

const AGENCY_DEFAULTS: Record<string, unknown> = {
  description: '',
  entry: null,
  parent_agency: null,
  cloud_enabled: true,
  instructions_file: null,
  output: { format: OutputFormat.MD, path: null },
  permissions: null,
  participants: [],
};

const AGENCY_MANAGED_KEYS = [
  'schema',
  'name',
  'description',
  'entry',
  'parent_agency',
  'cloud_enabled',
  'instructions_file',
  'output',
  'permissions',
  'participants',
  'steps',
] as const;

export function parseAgencyYaml(source: string): DotAgentsAgencyDocument {
  return DotAgentsAgencySchema.parse(parseYamlObject(source));
}

export function serializeAgencyYaml(agency: DotAgentsAgencyDocument, existingSource?: string | null): string {
  const compact = omitDefaults(
    {
      ...agency,
      schema: agency.schema ?? DOTAGENTS_SCHEMA_VERSION,
      steps: agency.steps.map(pruneStep),
    },
    AGENCY_DEFAULTS,
  );
  compact.schema = agency.schema ?? DOTAGENTS_SCHEMA_VERSION;
  compact.name = agency.name;
  compact.steps = agency.steps.map(pruneStep);
  return serializeYamlObject(compact, {
    existingSource,
    managedKeys: AGENCY_MANAGED_KEYS,
  });
}

// ---------------------------------------------------------------------------
// 5. SKILL.md, commands/*.md, templates/*.md
// ---------------------------------------------------------------------------

export const DotAgentsSkillFrontmatterSchema = z
  .object({
    name: z.string().min(1).optional(),
    description: z.string().default(''),
    globs: z.array(z.string().min(1)).optional(),
    triggers: z.array(z.string().min(1)).optional(),
    requires: z.array(z.string().min(1)).optional(),
    group: z.string().min(1).nullable().optional(),
  })
  .passthrough();

export type DotAgentsSkillFrontmatter = z.infer<typeof DotAgentsSkillFrontmatterSchema>;

export interface DotAgentsSkillDocument {
  frontmatter: DotAgentsSkillFrontmatter;
  body: string;
}

export function parseSkillMarkdown(source: string): DotAgentsSkillDocument {
  const { frontmatter, body } = parseFrontmatterMarkdown(source);
  return { frontmatter: DotAgentsSkillFrontmatterSchema.parse(frontmatter), body };
}

export function serializeSkillMarkdown(doc: DotAgentsSkillDocument, existingSource?: string | null): string {
  const compact = omitDefaults(doc.frontmatter, { description: '', group: null });
  return serializeFrontmatterMarkdown(compact, doc.body, { existingSource });
}

export const DotAgentsCommandFrontmatterSchema = z
  .object({
    schema: z.number().int().positive().default(DOTAGENTS_SCHEMA_VERSION),
    name: z.string().min(1),
    description: z.string().default(''),
  })
  .passthrough();

export type DotAgentsCommandFrontmatter = z.infer<typeof DotAgentsCommandFrontmatterSchema>;

export interface DotAgentsCommandDocument {
  frontmatter: DotAgentsCommandFrontmatter;
  inputTemplate: string;
}

export function parseCommandMarkdown(source: string): DotAgentsCommandDocument {
  const { frontmatter, body } = parseFrontmatterMarkdown(source);
  return { frontmatter: DotAgentsCommandFrontmatterSchema.parse(frontmatter), inputTemplate: body };
}

export function serializeCommandMarkdown(doc: DotAgentsCommandDocument, existingSource?: string | null): string {
  const compact = omitDefaults({ ...doc.frontmatter, schema: doc.frontmatter.schema ?? DOTAGENTS_SCHEMA_VERSION }, { description: '' });
  compact.schema = doc.frontmatter.schema ?? DOTAGENTS_SCHEMA_VERSION;
  compact.name = doc.frontmatter.name;
  return serializeFrontmatterMarkdown(compact, doc.inputTemplate, { existingSource });
}

export const DotAgentsTemplateFrontmatterSchema = z
  .object({
    schema: z.number().int().positive().default(DOTAGENTS_SCHEMA_VERSION),
    name: z.string().min(1),
    description: z.string().nullable().optional(),
    agent: z.string().min(1).nullable().optional(),
  })
  .passthrough();

export type DotAgentsTemplateFrontmatter = z.infer<typeof DotAgentsTemplateFrontmatterSchema>;

export interface DotAgentsTemplateDocument {
  frontmatter: DotAgentsTemplateFrontmatter;
  starterPrompt: string;
}

export function parseTemplateMarkdown(source: string): DotAgentsTemplateDocument {
  const { frontmatter, body } = parseFrontmatterMarkdown(source);
  return { frontmatter: DotAgentsTemplateFrontmatterSchema.parse(frontmatter), starterPrompt: body };
}

export function serializeTemplateMarkdown(doc: DotAgentsTemplateDocument, existingSource?: string | null): string {
  const compact = omitDefaults({ ...doc.frontmatter, schema: doc.frontmatter.schema ?? DOTAGENTS_SCHEMA_VERSION }, { description: null, agent: null });
  compact.schema = doc.frontmatter.schema ?? DOTAGENTS_SCHEMA_VERSION;
  compact.name = doc.frontmatter.name;
  return serializeFrontmatterMarkdown(compact, doc.starterPrompt, { existingSource });
}

// ---------------------------------------------------------------------------
// 6. hooks/*.yaml & triggers/*.yaml
// ---------------------------------------------------------------------------

/**
 * Portable reference to a DotAgents resource, written as `{type}:{name-or-id}`.
 * Names are resolved inside the target project on import; UUIDs remain valid for
 * snapshots and for hooks exported from older Lilka builds.
 */
export const DotAgentsHookReferenceSchema = z.string().trim().min(1).max(512);

/**
 * Steps run in declaration order. A step marked `parallel: true` joins the
 * previous parallel step and the whole run completes before the next sequential
 * step starts. This keeps the YAML readable while supporting fan-out/fan-in.
 */
export type DotAgentsHookFailurePolicy = z.infer<typeof DotAgentsHookFailurePolicySchema>;
export const DotAgentsHookFailurePolicySchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('continue') }).strict(),
  z.object({ kind: z.literal('stop') }).strict(),
  z
    .object({
      kind: z.literal('retry'),
      max_attempts: z.number().int().min(1).max(10).default(3),
      delay_ms: z.number().int().min(0).max(60_000).default(0),
    })
    .strict(),
  z.object({ kind: z.literal('fallback'), step: z.string().min(1).max(200) }).strict(),
]);

const HookStepCommonShape = {
  name: z.string().min(1).max(200).optional(),
  enabled: z.boolean().default(true),
  parallel: z.boolean().default(false),
  condition: HookConditionSchema.nullable().optional(),
  on_failure: DotAgentsHookFailurePolicySchema.default({ kind: 'continue' }),
};

export const DotAgentsHookActionSchema = z.discriminatedUnion('kind', [
  z
    .object({
      kind: z.literal('agent'),
      agent: DotAgentsHookReferenceSchema,
      input: z.string().max(100_000).default(''),
      model: DotAgentsHookReferenceSchema.optional(),
      engine_source: z.enum(['agent', 'conversation']).optional(),
      memory_scope: z.enum(['none', 'user', 'project', 'both']).optional(),
      timeout_ms: z.number().int().min(1).max(3_600_000).default(120_000),
    })
    .passthrough(),
  z
    .object({
      kind: z.literal('agency'),
      agency: DotAgentsHookReferenceSchema,
      input: z.string().max(100_000).default(''),
      await_result: z.boolean().default(true),
      memory_scope: z.enum(['none', 'user', 'project', 'both']).optional(),
      timeout_ms: z.number().int().min(1).max(3_600_000).default(600_000),
    })
    .passthrough(),
  z
    .object({
      kind: z.literal('command'),
      argv: z.array(z.string().max(100_000)).min(1).max(128),
      cwd: z.enum(['project', 'workspace']).default('project'),
      timeout_ms: z.number().int().min(1).max(3_600_000).default(30_000),
      output_limit: z.number().int().min(1).max(10_000_000).default(1_000_000),
      /** Optional stdin payload (e.g. the JSON event a harness hook expects). */
      input: z.string().max(100_000).default(''),
    })
    .passthrough(),
  z
    .object({
      kind: z.literal('script'),
      script: DotAgentsHookReferenceSchema,
      args: z.array(z.string().max(100_000)).max(128).default([]),
      timeout_ms: z.number().int().min(1).max(3_600_000).default(30_000),
      output_limit: z.number().int().min(1).max(10_000_000).default(1_000_000),
    })
    .passthrough(),
  z
    .object({
      kind: z.literal('tool'),
      tool: DotAgentsHookReferenceSchema,
      input: z.string().max(100_000).default(''),
    })
    .passthrough(),
  z
    .object({
      kind: z.literal('mcp'),
      server: DotAgentsHookReferenceSchema,
      tool: z.string().min(1).max(200),
      input: z.string().max(100_000).default(''),
    })
    .passthrough(),
  z
    .object({
      kind: z.literal('retrieval'),
      source: DotAgentsHookReferenceSchema,
      query: z.string().max(100_000).default(''),
      limit: z.number().int().min(1).max(100).default(5),
    })
    .passthrough(),
  z
    .object({
      kind: z.literal('transform'),
      transform: DotAgentsHookReferenceSchema,
      config: z.record(z.string(), z.json()).default({}),
    })
    .passthrough(),
]);

export type DotAgentsHookAction = z.infer<typeof DotAgentsHookActionSchema>;

export const DotAgentsHookStepSchema = z
  .object({
    ...HookStepCommonShape,
    action: DotAgentsHookActionSchema,
  })
  .passthrough();

export type DotAgentsHookStep = z.infer<typeof DotAgentsHookStepSchema>;

export const DotAgentsHookSchema = z
  .object({
    schema: z.number().int().positive().default(DOTAGENTS_SCHEMA_VERSION),
    name: z.string().min(1),
    description: z.string().default(''),
    event: HookEventNameSchema,
    scope: z.enum(['user', 'project', 'subproject', 'agent']).default('project'),
    agent: z.string().min(1).nullable().optional(),
    resolution: z.enum(['compose', 'override']).default('compose'),
    enabled: z.boolean().default(true),
    order: z.number().int().default(0),
    condition: HookConditionSchema.nullable().optional(),
    decision_prelude: z.record(z.string(), z.unknown()).nullable().optional(),
    steps: z.array(DotAgentsHookStepSchema).min(1).max(128),
  })
  .passthrough();

export type DotAgentsHookDocument = z.infer<typeof DotAgentsHookSchema>;

export function parseHookYaml(source: string): DotAgentsHookDocument {
  return DotAgentsHookSchema.parse(parseYamlObject(source));
}

const HOOK_DEFAULTS: Record<string, unknown> = {
  description: '',
  scope: 'project',
  agent: null,
  resolution: 'compose',
  enabled: true,
  order: 0,
  condition: null,
  decision_prelude: null,
};

const HOOK_STEP_DEFAULTS: Record<string, unknown> = {
  enabled: true,
  parallel: false,
  condition: null,
  on_failure: { kind: 'continue' },
};

function pruneHookStep(step: DotAgentsHookStep): Record<string, unknown> {
  const { action, ...rest } = step;
  const pruned = omitDefaults(rest, HOOK_STEP_DEFAULTS);
  pruned.name = step.name;
  pruned.action = action;
  return pruned;
}

export function serializeHookYaml(hook: DotAgentsHookDocument, existingSource?: string | null): string {
  const compact = omitDefaults({ ...hook, schema: hook.schema ?? DOTAGENTS_SCHEMA_VERSION, steps: hook.steps.map(pruneHookStep) }, HOOK_DEFAULTS);
  compact.schema = hook.schema ?? DOTAGENTS_SCHEMA_VERSION;
  compact.name = hook.name;
  compact.event = hook.event;
  compact.steps = hook.steps.map(pruneHookStep);
  return serializeYamlObject(compact, { existingSource });
}

export const DotAgentsTriggerSchema = z
  .object({
    schema: z.number().int().positive().default(DOTAGENTS_SCHEMA_VERSION),
    name: z.string().min(1),
    type: z.enum(TriggerType).default(TriggerType.FILE_WATCH),
    enabled: z.boolean().default(true),
    target: z
      .object({
        agency: z.string().min(1).nullable().optional(),
        agent: z.string().min(1).nullable().optional(),
        chat: z.string().min(1).nullable().optional(),
        source_agency: z.string().min(1).nullable().optional(),
      })
      .passthrough()
      .optional(),
    schedule: z
      .object({
        cron: z.string().nullable().optional(),
        timezone: z.string().nullable().optional(),
        scheduled_at: z.string().nullable().optional(),
        run_once: z.boolean().default(false),
        idle_duration: z.string().nullable().optional(),
      })
      .passthrough()
      .optional(),
    watch: z
      .object({
        folder_path: z.string().nullable().optional(),
        file_pattern: z.string().nullable().optional(),
        additions: z.boolean().default(true),
        modifications: z.boolean().default(false),
      })
      .passthrough()
      .optional(),
    resume_prompt: z.string().nullable().optional(),
  })
  .passthrough();

export type DotAgentsTriggerDocument = z.infer<typeof DotAgentsTriggerSchema>;

export function parseTriggerYaml(source: string): DotAgentsTriggerDocument {
  return DotAgentsTriggerSchema.parse(parseYamlObject(source));
}

export function serializeTriggerYaml(trigger: DotAgentsTriggerDocument, existingSource?: string | null): string {
  const compact = omitDefaults(
    { ...trigger, schema: trigger.schema ?? DOTAGENTS_SCHEMA_VERSION },
    {
      enabled: true,
      schedule: { cron: null, timezone: null, scheduled_at: null, run_once: false, idle_duration: null },
      watch: { folder_path: null, file_pattern: null, additions: true, modifications: false },
      resume_prompt: null,
    },
  );
  compact.schema = trigger.schema ?? DOTAGENTS_SCHEMA_VERSION;
  compact.name = trigger.name;
  compact.type = trigger.type;
  return serializeYamlObject(compact, { existingSource });
}

// biome-ignore-end lint/style/useNamingConvention: Portable DotAgents YAML schemas use snake_case field names.
