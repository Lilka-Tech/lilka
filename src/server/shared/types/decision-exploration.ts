import { z } from 'zod';

export const EXPLORATION_DOMAINS = ['filesystem', 'code', 'git_review', 'mcp'] as const;
const ExplorationDomainSchema = z.enum(EXPLORATION_DOMAINS);
export type ExplorationDomain = z.infer<typeof ExplorationDomainSchema>;

export const EXPLORATION_SELECTION_STRATEGIES = ['choice', 'hybrid', 'noul_batch', 'score_batch'] as const;
const ExplorationSelectionStrategySchema = z.enum(EXPLORATION_SELECTION_STRATEGIES);
export type ExplorationSelectionStrategy = z.infer<typeof ExplorationSelectionStrategySchema>;

export const EXPLORATION_ENTITY_KINDS = [
  'dir',
  'path',
  'symbol',
  'hunk',
  'commit',
  'error',
  'trace_id',
  'span_id',
  'service',
  'env',
  'host',
  'endpoint',
  'monitor',
  'metric',
  'term',
] as const;
const ExplorationEntityKindSchema = z.enum(EXPLORATION_ENTITY_KINDS);
export type ExplorationEntityKind = z.infer<typeof ExplorationEntityKindSchema>;

export const EXPLORATION_FINDING_CATEGORIES = [
  'bug',
  'security',
  'concurrency',
  'error_handling',
  'performance',
  'contract_break',
  'maintainability',
  'observability',
  'clean',
] as const;
const ExplorationFindingCategorySchema = z.enum(EXPLORATION_FINDING_CATEGORIES);
export type ExplorationFindingCategory = z.infer<typeof ExplorationFindingCategorySchema>;

export const EXPLORATION_FINDING_SEVERITIES = ['critical', 'high', 'medium', 'low', 'info'] as const;
const ExplorationFindingSeveritySchema = z.enum(EXPLORATION_FINDING_SEVERITIES);
export type ExplorationFindingSeverity = z.infer<typeof ExplorationFindingSeveritySchema>;

const ExplorationHintsSchema = z
  .object({
    paths: z.array(z.string().trim().min(1).max(512)).max(64).optional(),
    dirs: z.array(z.string().trim().min(1).max(512)).max(64).optional(),
    symbols: z.array(z.string().trim().min(1).max(256)).max(64).optional(),
    services: z.array(z.string().trim().min(1).max(256)).max(64).optional(),
    envs: z.array(z.string().trim().min(1).max(128)).max(32).optional(),
    terms: z.array(z.string().trim().min(1).max(256)).max(64).optional(),
    traceIds: z.array(z.string().trim().min(1).max(256)).max(32).optional(),
    endpoints: z.array(z.string().trim().min(1).max(512)).max(32).optional(),
  })
  .strict();
export type ExplorationHints = z.infer<typeof ExplorationHintsSchema>;

const EXPLORATION_BUDGET_LIMITS = Object.freeze({
  maxSteps: 48,
  maxProviderCalls: 128,
  maxToolExecutions: 160,
  maxParallelTools: 8,
  maxNoProgressSteps: 12,
  timeoutMs: 300_000,
  maxStateBytes: 1_500_000,
  maxBeamWidth: 6,
});

export const ExplorationBudgetSchema = z
  .object({
    maxSteps: z.number().int().min(1).max(EXPLORATION_BUDGET_LIMITS.maxSteps).default(12),
    maxProviderCalls: z.number().int().min(1).max(EXPLORATION_BUDGET_LIMITS.maxProviderCalls).default(32),
    maxToolExecutions: z.number().int().min(1).max(EXPLORATION_BUDGET_LIMITS.maxToolExecutions).default(40),
    maxParallelTools: z.number().int().min(1).max(EXPLORATION_BUDGET_LIMITS.maxParallelTools).default(4),
    maxNoProgressSteps: z.number().int().min(1).max(EXPLORATION_BUDGET_LIMITS.maxNoProgressSteps).default(3),
    timeoutMs: z.number().int().min(1_000).max(EXPLORATION_BUDGET_LIMITS.timeoutMs).default(60_000),
    maxStateBytes: z.number().int().min(8_192).max(EXPLORATION_BUDGET_LIMITS.maxStateBytes).default(262_144),
    stopConfidenceThreshold: z.number().min(0.4).max(0.99).default(0.78),
    minStepsBeforeStop: z.number().int().min(0).max(16).default(1),
  })
  .strict();
export type ExplorationBudget = z.infer<typeof ExplorationBudgetSchema>;

export const DEFAULT_EXPLORATION_BUDGET: ExplorationBudget = ExplorationBudgetSchema.parse({});

export const ExplorationRequestSchema = z
  .object({
    objective: z.string().trim().min(1).max(8_000),
    focus: z.string().trim().min(1).max(2_000).optional(),
    domains: z.array(ExplorationDomainSchema).min(1).max(4).optional(),
    mcpServers: z.array(z.string().trim().min(1).max(128)).max(32).optional(),
    hints: ExplorationHintsSchema.optional(),
    modelId: z.string().trim().min(1).max(128).optional(),
    beamWidth: z.number().int().min(1).max(EXPLORATION_BUDGET_LIMITS.maxBeamWidth).default(3),
    selectionStrategy: ExplorationSelectionStrategySchema.default('choice'),
    budget: ExplorationBudgetSchema.partial().optional(),
    outputFormat: z.enum(['dossier_json', 'markdown']).default('dossier_json'),
  })
  .strict();
export type ExplorationRequest = z.infer<typeof ExplorationRequestSchema>;

const AgentExplorationConfigSchema = z
  .object({
    enabledDomains: z.array(ExplorationDomainSchema).min(1).max(4).optional(),
    beamWidth: z.number().int().min(1).max(EXPLORATION_BUDGET_LIMITS.maxBeamWidth).optional(),
    maxSteps: z.number().int().min(1).max(EXPLORATION_BUDGET_LIMITS.maxSteps).optional(),
    stopConfidenceThreshold: z.number().min(0.4).max(0.99).optional(),
    selectionStrategy: ExplorationSelectionStrategySchema.optional(),
  })
  .strict();
export type AgentExplorationConfig = z.infer<typeof AgentExplorationConfigSchema>;
export const NullableAgentExplorationConfigSchema = AgentExplorationConfigSchema.nullable().optional();

const McpDeclarativeCatalogBindingSchema = z
  .object({
    catalogKey: z.string().trim().min(1).max(128),
    entityKind: ExplorationEntityKindSchema.optional(),
    toolPattern: z.string().trim().min(1).max(256),
    defaultArgs: z.record(z.string(), z.unknown()).optional(),
    valueFields: z.array(z.string().trim().min(1).max(64)).min(1).max(8).default(['name', 'id']),
  })
  .strict();
export type McpDeclarativeCatalogBinding = z.infer<typeof McpDeclarativeCatalogBindingSchema>;

const McpDeclarativeParameterFacetSchema = z
  .object({
    name: z.string().trim().min(1).max(128),
    prompt: z.string().trim().min(1).max(512),
    required: z.boolean().default(false),
    sourceKind: z.enum(['static_enum', 'catalog', 'entity_pool', 'discrete_buckets', 'boolean_noul']),
    staticOptions: z
      .array(
        z.object({
          label: z.string().trim().min(1).max(256),
          value: z.union([z.string(), z.number(), z.boolean()]),
        }),
      )
      .max(64)
      .optional(),
    catalogKey: z.string().trim().min(1).max(128).optional(),
    entityKinds: z.array(ExplorationEntityKindSchema).max(8).optional(),
    buckets: z
      .array(
        z.object({
          label: z.string().trim().min(1).max(128),
          value: z.number(),
        }),
      )
      .max(16)
      .optional(),
    trueLabel: z.string().trim().min(1).max(256).optional(),
    falseLabel: z.string().trim().min(1).max(256).optional(),
    allowSkipDescription: z.string().trim().min(1).max(256).optional(),
    beamMaxFanOut: z.number().int().min(1).max(6).optional(),
  })
  .strict();
export type McpDeclarativeParameterFacet = z.infer<typeof McpDeclarativeParameterFacetSchema>;

const McpDeclarativeComposedQuerySchema = z
  .object({
    targetArg: z.string().trim().min(1).max(128),
    joiner: z.string().max(16).default(' '),
    fallbackValue: z.string().max(128).default('*'),
    clauses: z
      .array(
        z.object({
          paramName: z.string().trim().min(1).max(128),
          prefix: z.string().max(64).default(''),
          suffix: z.string().max(64).default(''),
          omitValues: z.array(z.string().max(64)).max(8).optional(),
        }),
      )
      .min(1)
      .max(16),
  })
  .strict();

const McpDeclarativeToolBindingSchema = z
  .object({
    id: z.string().trim().min(1).max(128),
    toolPattern: z.string().trim().min(1).max(256),
    role: z.enum(['catalog', 'probe', 'inspect', 'triage']).default('probe'),
    description: z.string().trim().min(1).max(512),
    parameters: z.array(McpDeclarativeParameterFacetSchema).max(16),
    composedQuery: McpDeclarativeComposedQuerySchema.optional(),
    argOrder: z.array(z.string().trim().min(1).max(128)).max(24).optional(),
    ignoreForSemanticKey: z.array(z.string().trim().min(1).max(128)).max(12).optional(),
  })
  .strict();
export type McpDeclarativeToolBinding = z.infer<typeof McpDeclarativeToolBindingSchema>;

export const McpExplorationProfileConfigSchema = z
  .object({
    enabled: z.boolean().default(true),
    preset: z.enum(['auto', 'datadog', 'custom']).default('auto'),
    readOnlyToolAllowlist: z.array(z.string().trim().min(1).max(200)).max(64).default([]),
    blockedTools: z.array(z.string().trim().min(1).max(200)).max(64).default([]),
    catalogBindings: z.array(McpDeclarativeCatalogBindingSchema).max(16).default([]),
    toolBindings: z.array(McpDeclarativeToolBindingSchema).max(32).default([]),
  })
  .strict();
export type McpExplorationProfileConfig = z.infer<typeof McpExplorationProfileConfigSchema>;
export const NullableMcpExplorationProfileConfigSchema = McpExplorationProfileConfigSchema.nullable().optional();

export const McpExplorationPreviewSchema = z.object({
  mcpId: z.string().min(1),
  mcpName: z.string().min(1),
  enabled: z.boolean(),
  activeProfile: z.enum(['disabled', 'datadog', 'custom', 'auto_schema']),
  readOnlyTools: z.array(
    z.object({
      name: z.string(),
      sourceName: z.string(),
      compiledToolId: z.string(),
      role: z.enum(['catalog', 'probe', 'inspect', 'triage']),
      source: z.enum(['datadog_preset', 'custom_profile', 'auto_schema']),
      parameterNames: z.array(z.string()),
    }),
  ),
  blockedTools: z.array(
    z.object({
      name: z.string(),
      sourceName: z.string(),
      reason: z.enum(['mutating_verb', 'explicitly_blocked', 'non_readonly_heuristic']),
    }),
  ),
  catalogKeys: z.array(z.string()),
});
export type McpExplorationPreview = z.infer<typeof McpExplorationPreviewSchema>;

const ExplorationCitationSchema = z.object({
  kind: z.enum(['file', 'symbol', 'git_hunk', 'git_commit', 'mcp_log', 'mcp_trace', 'mcp_monitor', 'mcp_metric', 'mcp_item']),
  ref: z.string().min(1).max(1_024),
  startLine: z.number().int().positive().optional(),
  endLine: z.number().int().positive().optional(),
  label: z.string().max(512).optional(),
});
export type ExplorationCitation = z.infer<typeof ExplorationCitationSchema>;

const ExplorationEvidenceItemSchema = z.object({
  id: z.string().min(1).max(128),
  pack: z.string().min(1).max(128),
  toolId: z.string().min(1).max(128),
  step: z.number().int().nonnegative(),
  summary: z.string().max(2_000),
  excerpt: z.string().max(16_000),
  arguments: z.record(z.string(), z.unknown()),
  citations: z.array(ExplorationCitationSchema),
  relevanceScore: z.number().min(0).max(4).default(2),
  confidence: z.number().min(0).max(1).optional(),
  harvestedEntities: z.record(z.string(), z.array(z.string())).optional(),
});
export type ExplorationEvidenceItem = z.infer<typeof ExplorationEvidenceItemSchema>;

const ExplorationFindingSchema = z.object({
  id: z.string().min(1).max(128),
  category: ExplorationFindingCategorySchema,
  severity: ExplorationFindingSeveritySchema,
  title: z.string().min(1).max(300),
  summary: z.string().min(1).max(4_000),
  confidence: z.number().min(0).max(1),
  citations: z.array(ExplorationCitationSchema),
  evidenceIds: z.array(z.string().min(1).max(128)),
});
export type ExplorationFinding = z.infer<typeof ExplorationFindingSchema>;

const ExplorationTraceEntrySchema = z.object({
  sequence: z.number().int().positive(),
  step: z.number().int().nonnegative(),
  kind: z.enum(['bootstrap', 'decision_pass', 'parameter_pass', 'tournament_shard', 'probe', 'triage', 'stop']),
  toolId: z.string().max(128).optional(),
  selectedOptionId: z.string().max(128).optional(),
  confidence: z.number().min(0).max(1).optional(),
  stopProbability: z.number().min(0).max(1).optional(),
  relevanceScore: z.number().min(0).max(4).optional(),
  shardCount: z.number().int().positive().optional(),
  beamSize: z.number().int().nonnegative().optional(),
  durationMs: z.number().nonnegative(),
  outcome: z.string().max(512),
});
export type ExplorationTraceEntry = z.infer<typeof ExplorationTraceEntrySchema>;

const ExplorationDossierSchema = z.object({
  status: z.enum(['completed', 'partial', 'failed']),
  stopReason: z.string().min(1).max(256),
  objective: z.string().min(1).max(8_000),
  model: z.object({
    id: z.string().min(1),
    name: z.string().min(1),
    provider: z.string().min(1),
    contextWindow: z.number().int().positive().nullable().optional(),
  }),
  metrics: z.object({
    steps: z.number().int().nonnegative(),
    providerCalls: z.number().int().nonnegative(),
    toolExecutions: z.number().int().nonnegative(),
    evidenceCount: z.number().int().nonnegative(),
    findingCount: z.number().int().nonnegative(),
    durationMs: z.number().nonnegative(),
  }),
  evidence: z.array(ExplorationEvidenceItemSchema),
  findings: z.array(ExplorationFindingSchema),
  entityPoolStats: z.record(z.string(), z.number().int().nonnegative()),
  trace: z.array(ExplorationTraceEntrySchema),
  markdown: z.string(),
});
export type ExplorationDossier = z.infer<typeof ExplorationDossierSchema>;

export type ExplorationStreamEvent =
  | {
      type: 'exploration-started';
      objective: string;
      model: { id: string; name: string; provider: string };
      packs: string[];
    }
  | {
      type: 'exploration-catalog-ready';
      catalogKeys: string[];
      entityCounts: Record<string, number>;
    }
  | {
      type: 'exploration-decision';
      step: number;
      toolId: string;
      confidence?: number;
      stopProbability?: number;
      beamSize: number;
    }
  | {
      type: 'exploration-probe-start';
      step: number;
      probeId: string;
      toolId: string;
      arguments: Record<string, unknown>;
    }
  | {
      type: 'exploration-probe-result';
      step: number;
      probeId: string;
      toolId: string;
      ok: boolean;
      summary: string;
      durationMs: number;
      evidenceId?: string;
      error?: string;
    }
  | {
      type: 'exploration-completed';
      dossier: ExplorationDossier;
    };
