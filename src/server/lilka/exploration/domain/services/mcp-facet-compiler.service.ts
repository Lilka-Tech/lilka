import { Injectable, Optional } from '@nestjs/common';
import { classifyMcpToolReadOnly, matchToolPattern } from '@/server/shared/exploration/mcp-facet-preview';
import type {
  ExplorationEntityKind,
  McpDeclarativeCatalogBinding,
  McpDeclarativeParameterFacet,
  McpDeclarativeToolBinding,
} from '@/server/shared/types/decision-exploration';
import type {
  ExplorationOptionItem,
  ExplorationPack,
  ExplorationParameterSpec,
  ExplorationRuntimeContext,
  ExplorationToolDefinition,
} from '../contracts/exploration-pack.contract';
import type { McpFacetSourceContract, McpFacetToolDescriptor } from '../contracts/mcp-facet-source.contract';
import { DATADOG_FACET_PROFILE, type McpFacetProfile } from '../profiles/datadog-facet.profile';
import { canonicalizeExplorationArgs, normalizeFacetQueryString } from './canonical-args';

function isReadOnlyMcpTool(descriptor: McpFacetToolDescriptor): boolean {
  if (descriptor.explorationProfile?.enabled === false) return false;
  return classifyMcpToolReadOnly(descriptor, descriptor.explorationProfile).allowed;
}

function extractRawCatalogArray(raw: unknown): unknown[] {
  if (Array.isArray(raw)) return raw;
  if (!raw || typeof raw !== 'object') return [];
  const found = Object.values(raw as Record<string, unknown>).find((v) => Array.isArray(v));
  return Array.isArray(found) ? found : [];
}

function firstCatalogField(attrs: Record<string, unknown>, rec: Record<string, unknown>, valueFields: readonly string[]): string | null {
  for (const field of valueFields) {
    const candidate = attrs[field] ?? rec[field];
    if (typeof candidate === 'string' && candidate.trim()) return candidate.trim();
  }
  return null;
}

function extractCatalogItemValue(item: unknown, valueFields: readonly string[]): string | null {
  if (typeof item === 'string') return item.trim() || null;
  if (!item || typeof item !== 'object') return null;
  const rec = item as Record<string, unknown>;
  const attrs = rec.attributes && typeof rec.attributes === 'object' ? (rec.attributes as Record<string, unknown>) : rec;
  return firstCatalogField(attrs, rec, valueFields);
}

function extractDeclarativeCatalogOptions(raw: unknown, binding: McpDeclarativeCatalogBinding): ExplorationOptionItem[] {
  const seen = new Set<string>();
  const out: ExplorationOptionItem[] = [];
  for (const item of extractRawCatalogArray(raw).slice(0, 200)) {
    const val = extractCatalogItemValue(item, binding.valueFields);
    if (!val || seen.has(val)) continue;
    seen.add(val);
    out.push({ key: val, value: val, label: val });
  }
  return out;
}

const DECLARATIVE_SOURCE_RESOLVERS: Record<
  McpDeclarativeParameterFacet['sourceKind'],
  (facet: McpDeclarativeParameterFacet) => ExplorationParameterSpec['source'] | null
> = {
  static_enum: (facet) => {
    const options = (facet.staticOptions ?? []).map((opt) => ({ key: String(opt.value), value: opt.value, label: opt.label }));
    return options.length > 0 ? { kind: 'static_enum', options } : null;
  },
  catalog: (facet) => (facet.catalogKey ? { kind: 'catalog', catalogKey: facet.catalogKey } : null),
  entity_pool: (facet) => ({
    kind: 'entity_pool',
    entityKinds: facet.entityKinds?.length ? facet.entityKinds : (['term'] as ExplorationEntityKind[]),
    ...(facet.catalogKey ? { includeCatalogKeys: [facet.catalogKey] } : {}),
  }),
  discrete_buckets: (facet) => (facet.buckets?.length ? { kind: 'discrete_buckets', buckets: facet.buckets } : null),
  boolean_noul: (facet) => ({
    kind: 'boolean_noul',
    trueLabel: facet.trueLabel ?? `Enable ${facet.name}`,
    falseLabel: facet.falseLabel ?? `Disable ${facet.name}`,
  }),
};

function resolveDeclarativeSource(facet: McpDeclarativeParameterFacet): ExplorationParameterSpec['source'] | null {
  const resolver = DECLARATIVE_SOURCE_RESOLVERS[facet.sourceKind];
  return resolver ? resolver(facet) : null;
}

function compileDeclarativeParameter(facet: McpDeclarativeParameterFacet): ExplorationParameterSpec | null {
  const source = resolveDeclarativeSource(facet);
  if (!source) return null;
  const allowSkipOption =
    !facet.required && facet.allowSkipDescription && source.kind !== 'boolean_noul' ? { description: facet.allowSkipDescription } : undefined;
  const beam =
    facet.beamMaxFanOut && facet.beamMaxFanOut > 1 && source.kind !== 'boolean_noul' ? { maxFanOut: facet.beamMaxFanOut, minProbability: 0.15 } : undefined;
  return { name: facet.name, prompt: facet.prompt, required: facet.required, source, allowSkipOption, beam };
}

function buildComposedQuerySpec(cq: NonNullable<McpDeclarativeToolBinding['composedQuery']>): ExplorationParameterSpec {
  return {
    name: cq.targetArg,
    prompt: `Compiled query for ${cq.targetArg}`,
    required: true,
    source: {
      kind: 'composed_query',
      build: (selectedArgs) => {
        const parts: string[] = [];
        for (const clause of cq.clauses) {
          const str = selectedArgs[clause.paramName] == null ? '' : String(selectedArgs[clause.paramName]).trim();
          if (!str || clause.omitValues?.some((omit) => omit.toLowerCase() === str.toLowerCase())) continue;
          parts.push(`${clause.prefix}${str}${clause.suffix}`);
        }
        return parts.length > 0 ? [...new Set(parts)].sort((a, b) => a.localeCompare(b)).join(cq.joiner) : cq.fallbackValue;
      },
    },
  };
}

function buildDeclarativeToolDefinition(
  binding: McpDeclarativeToolBinding,
  descriptor: McpFacetToolDescriptor,
  source: McpFacetSourceContract,
): ExplorationToolDefinition {
  const parameters = binding.parameters.map(compileDeclarativeParameter).filter((p): p is ExplorationParameterSpec => p !== null);
  if (binding.composedQuery) parameters.push(buildComposedQuerySpec(binding.composedQuery));

  const rawProps = descriptor.parametersSchema?.properties;
  const schemaProps = (rawProps && typeof rawProps === 'object' ? rawProps : {}) as Record<string, Record<string, unknown>>;
  const orderedKeys = binding.argOrder ?? Object.keys(schemaProps);

  return {
    id: binding.id,
    pack: `mcp:custom:${descriptor.mcpName ?? 'server'}`,
    domain: 'mcp',
    role: binding.role,
    readOnly: true,
    description: `${binding.description} (MCP: ${descriptor.name})`,
    parameters,
    canonicalizeArgs: (selectedArgs) =>
      canonicalizeExplorationArgs(selectedArgs, {
        orderedKeys: binding.argOrder ?? parameters.map((p) => p.name),
        ignoreForSemanticKey: binding.ignoreForSemanticKey ?? ['limit'],
        omitStringValues: ['', 'all'],
        ...(binding.composedQuery ? { normalizeValues: { [binding.composedQuery.targetArg]: normalizeFacetQueryString } } : {}),
      }),
    execute: async (selectedArgs, ctx) => {
      const mcpArgs = canonicalizeExplorationArgs(selectedArgs, { orderedKeys, schemaProperties: schemaProps, omitStringValues: ['', 'all'] }).args;
      const raw = await source.executeTool(descriptor.name, mcpArgs, ctx.signal, descriptor.mcpId);
      const excerpt = typeof raw === 'string' ? raw : JSON.stringify(raw ?? null, null, 2);
      return {
        summary: `MCP ${descriptor.name} returned ${Array.isArray(raw) ? `${raw.length} item(s)` : 'result'}`,
        excerpt: excerpt.slice(0, 8_000),
        raw,
        citations: [{ kind: 'mcp_item', ref: `mcp:${descriptor.name}` }],
      };
    },
  };
}

const ENTITY_KIND_RULES: ReadonlyArray<readonly [RegExp, readonly ExplorationEntityKind[]]> = [
  [/trace/, ['trace_id']],
  [/span/, ['span_id']],
  [/service/, ['service']],
  [/^(?:env|.*environment.*)$/, ['env']],
  [/host/, ['host']],
  [/endpoint|resource|route|url/, ['endpoint']],
  [/monitor/, ['monitor']],
  [/metric/, ['metric']],
  [/error|exception/, ['error']],
  [/^(?:sha|.*commit.*)$/, ['commit']],
  [/symbol|function|class/, ['symbol']],
  [/dir|folder/, ['dir']],
  [/path|file/, ['path']],
  [/^(?:q|.*(?:query|search|filter|term).*)$/, ['error', 'symbol', 'endpoint', 'service', 'term']],
];

function inferEntityKindsForProperty(propName: string): ExplorationEntityKind[] | null {
  const lower = propName.toLowerCase();
  const matched = ENTITY_KIND_RULES.find(([pattern]) => pattern.test(lower));
  return matched ? [...matched[1]] : null;
}

function buildNumericBuckets(name: string, schema: Record<string, unknown>) {
  const min = typeof schema.minimum === 'number' ? schema.minimum : 1;
  const max = typeof schema.maximum === 'number' ? schema.maximum : 100;
  const def = typeof schema.default === 'number' ? schema.default : undefined;
  const rawValues = [...new Set([min, def, 10, 25, 50, Math.min(max, 100)].filter((v): v is number => typeof v === 'number' && v >= min && v <= max))].sort(
    (a, b) => a - b,
  );
  return (rawValues.length > 0 ? rawValues : [min]).slice(0, 8).map((value) => ({ label: `${name} = ${value}`, value }));
}

function resolveSchemaPropertySource(name: string, schema: Record<string, unknown>): ExplorationParameterSpec['source'] | null {
  if (Array.isArray(schema.enum) && schema.enum.length > 0) {
    return { kind: 'static_enum', options: schema.enum.slice(0, 200).map((val) => ({ key: String(val), value: val, label: String(val) })) };
  }
  if (schema.type === 'boolean') {
    return { kind: 'boolean_noul', trueLabel: `Enable ${name} (true)`, falseLabel: `Disable ${name} (false)`, defaultValue: schema.default === true };
  }
  if (schema.type === 'integer' || schema.type === 'number') return { kind: 'discrete_buckets', buckets: buildNumericBuckets(name, schema) };
  if (schema.type === 'string') {
    const entityKinds = inferEntityKindsForProperty(name);
    return entityKinds ? { kind: 'entity_pool', entityKinds } : null;
  }
  return null;
}

function compileSchemaProperty(name: string, schema: Record<string, unknown>, required: boolean): ExplorationParameterSpec | null {
  const source = resolveSchemaPropertySource(name, schema);
  if (!source) return null;
  const prompt = typeof schema.description === 'string' && schema.description.trim() ? schema.description.trim() : `Select value for ${name}.`;
  const allowSkipOption = required || source.kind === 'boolean_noul' ? undefined : { description: `Omit optional parameter "${name}".` };
  return { name, prompt, required, source, ...(allowSkipOption ? { allowSkipOption } : {}) };
}

type MatchedCatalogEntry = {
  binding: {
    readonly catalogKey: string;
    readonly entityKind?: ExplorationEntityKind;
    readonly defaultArgs?: Record<string, unknown>;
    readonly extractOptions: (raw: unknown) => ExplorationOptionItem[];
  };
  descriptor: McpFacetToolDescriptor;
};

function applySingleServerCustomProfile(
  serverDescriptors: readonly McpFacetToolDescriptor[],
  source: McpFacetSourceContract,
  claimed: Set<string>,
  matchedCatalogs: MatchedCatalogEntry[],
  compiledTools: ExplorationToolDefinition[],
): void {
  const customProfile = serverDescriptors.find((d) => d.explorationProfile)?.explorationProfile;
  if (!customProfile) return;
  for (const catBinding of customProfile.catalogBindings ?? []) {
    const match = serverDescriptors.find((d) => matchToolPattern(catBinding.toolPattern, d.sourceName ?? d.name));
    if (!match) continue;
    claimed.add(match.name);
    matchedCatalogs.push({
      descriptor: match,
      binding: {
        catalogKey: catBinding.catalogKey,
        entityKind: catBinding.entityKind,
        defaultArgs: catBinding.defaultArgs,
        extractOptions: (raw) => extractDeclarativeCatalogOptions(raw, catBinding),
      },
    });
  }
  for (const toolBinding of customProfile.toolBindings ?? []) {
    const match = serverDescriptors.find((d) => !claimed.has(d.name) && matchToolPattern(toolBinding.toolPattern, d.sourceName ?? d.name));
    if (!match) continue;
    claimed.add(match.name);
    compiledTools.push(buildDeclarativeToolDefinition(toolBinding, match, source));
  }
}

function compileCustomServerProfiles(
  readOnlyDescriptors: readonly McpFacetToolDescriptor[],
  source: McpFacetSourceContract,
  claimed: Set<string>,
  matchedCatalogs: MatchedCatalogEntry[],
  compiledTools: ExplorationToolDefinition[],
): void {
  const byServer = new Map<string, McpFacetToolDescriptor[]>();
  for (const descriptor of readOnlyDescriptors) {
    const key = descriptor.mcpId ?? descriptor.mcpName ?? '__default__';
    const bucket = byServer.get(key) ?? [];
    bucket.push(descriptor);
    byServer.set(key, bucket);
  }
  for (const serverDescriptors of byServer.values()) {
    applySingleServerCustomProfile(serverDescriptors, source, claimed, matchedCatalogs, compiledTools);
  }
}

function compileBuiltInProfile(
  profile: McpFacetProfile,
  readOnlyDescriptors: readonly McpFacetToolDescriptor[],
  source: McpFacetSourceContract,
  claimed: Set<string>,
  matchedCatalogs: MatchedCatalogEntry[],
  compiledTools: ExplorationToolDefinition[],
): void {
  const matching = readOnlyDescriptors.filter(
    (descriptor) =>
      !claimed.has(descriptor.name) &&
      descriptor.explorationProfile?.preset !== 'custom' &&
      (descriptor.explorationProfile?.preset === profile.id || profile.matchesDescriptor(descriptor)),
  );
  if (matching.length === 0) return;

  for (const catalogBinding of profile.catalogBindings) {
    const match = matching.find((descriptor) => catalogBinding.toolMatcher.test(descriptor.sourceName ?? descriptor.name));
    if (!match) continue;
    matchedCatalogs.push({ binding: catalogBinding, descriptor: match });
    claimed.add(match.name);
  }

  for (const toolBinding of profile.toolBindings) {
    const match = matching.find((descriptor) => !claimed.has(descriptor.name) && toolBinding.toolMatcher.test(descriptor.sourceName ?? descriptor.name));
    if (!match) continue;
    claimed.add(match.name);
    const canonicalizer = toolBinding.canonicalizeArgs;
    compiledTools.push({
      id: toolBinding.id,
      pack: `mcp:${profile.id}`,
      domain: 'mcp',
      role: toolBinding.role,
      readOnly: true,
      description: `${toolBinding.description} (MCP: ${match.name})`,
      parameters: toolBinding.parameters,
      ...(canonicalizer ? { canonicalizeArgs: (selectedArgs) => canonicalizer(selectedArgs) } : {}),
      execute: async (selectedArgs, ctx) => {
        const mcpArgs = toolBinding.mapArgs(selectedArgs, match);
        const raw = await source.executeTool(match.name, mcpArgs, ctx.signal, match.mcpId);
        if (toolBinding.formatResult) return { ...toolBinding.formatResult(raw, selectedArgs), raw };
        const excerpt = typeof raw === 'string' ? raw : JSON.stringify(raw ?? null, null, 2);
        return {
          summary: `MCP ${match.name} returned data`,
          excerpt: excerpt.slice(0, 8_000),
          raw,
          citations: [{ kind: 'mcp_item', ref: `mcp:${match.name}` }],
        };
      },
    });
  }
}

function collectAutoSchemaParams(props: Record<string, Record<string, unknown>>, requiredSet: ReadonlySet<string>): ExplorationParameterSpec[] | null {
  const parameters: ExplorationParameterSpec[] = [];
  for (const [propName, propSchema] of Object.entries(props)) {
    const isReq = requiredSet.has(propName);
    const compiled = compileSchemaProperty(propName, propSchema ?? {}, isReq);
    if (!compiled) {
      if (isReq) return null;
      continue;
    }
    parameters.push(compiled);
  }
  return parameters;
}

function compileAutoSchemaDescriptor(descriptor: McpFacetToolDescriptor, source: McpFacetSourceContract): ExplorationToolDefinition | null {
  const schema = descriptor.parametersSchema ?? {};
  const props = (schema.properties && typeof schema.properties === 'object' ? schema.properties : {}) as Record<string, Record<string, unknown>>;
  const requiredSet = new Set(Array.isArray(schema.required) ? (schema.required as string[]) : []);
  const parameters = collectAutoSchemaParams(props, requiredSet);
  if (!parameters) return null;

  const schemaKeyOrder = Object.keys(props);
  return {
    id: `mcp_probe_${descriptor.name.replace(/[^A-Za-z0-9_.-]/g, '_').slice(0, 80)}`,
    pack: `mcp:${descriptor.mcpName ?? 'generic'}`,
    domain: 'mcp',
    role: 'probe',
    readOnly: true,
    description: descriptor.description || `Read-only MCP probe ${descriptor.name}`,
    parameters,
    canonicalizeArgs: (selectedArgs) =>
      canonicalizeExplorationArgs(selectedArgs, {
        orderedKeys: schemaKeyOrder,
        ignoreForSemanticKey: ['limit', 'page_size', 'max_results'],
        schemaProperties: props,
      }),
    execute: async (selectedArgs, ctx) => {
      const orderedArgs = canonicalizeExplorationArgs(selectedArgs, { orderedKeys: schemaKeyOrder, schemaProperties: props }).args;
      const raw = await source.executeTool(descriptor.name, orderedArgs, ctx.signal, descriptor.mcpId);
      const excerpt = typeof raw === 'string' ? raw : JSON.stringify(raw ?? null, null, 2);
      return {
        summary: `MCP ${descriptor.name} returned ${Array.isArray(raw) ? `${raw.length} item(s)` : 'result'}`,
        excerpt: excerpt.slice(0, 8_000),
        raw,
        citations: [{ kind: 'mcp_item', ref: `mcp:${descriptor.name}` }],
      };
    },
  };
}

@Injectable()
export class McpFacetCompilerService {
  private readonly profiles: readonly McpFacetProfile[];

  constructor(@Optional() profiles?: readonly McpFacetProfile[]) {
    this.profiles = profiles ?? [DATADOG_FACET_PROFILE];
  }

  static isReadOnlyMcpTool(descriptor: McpFacetToolDescriptor): boolean {
    return isReadOnlyMcpTool(descriptor);
  }

  buildPack(source: McpFacetSourceContract, descriptors: readonly McpFacetToolDescriptor[]): ExplorationPack {
    const readOnlyDescriptors = descriptors.filter(isReadOnlyMcpTool);
    const compiledTools: ExplorationToolDefinition[] = [];
    const matchedCatalogs: MatchedCatalogEntry[] = [];
    const claimed = new Set<string>();

    compileCustomServerProfiles(readOnlyDescriptors, source, claimed, matchedCatalogs, compiledTools);
    for (const profile of this.profiles) compileBuiltInProfile(profile, readOnlyDescriptors, source, claimed, matchedCatalogs, compiledTools);
    for (const descriptor of readOnlyDescriptors) {
      if (claimed.has(descriptor.name)) continue;
      const autoTool = compileAutoSchemaDescriptor(descriptor, source);
      if (autoTool) compiledTools.push(autoTool);
    }

    return {
      id: 'mcp',
      domain: 'mcp',
      description: 'Read-only MCP facet exploration pack (profiled + generic schema-compiled tools)',
      isAvailable: (ctx: ExplorationRuntimeContext) => ctx.permittedMcpNames.length > 0 && compiledTools.length > 0,
      async bootstrapCatalogs(ctx) {
        const catalogs: Record<string, ExplorationOptionItem[]> = {
          dd_envs: [
            { key: 'prod', value: 'prod', label: 'prod (production)' },
            { key: 'staging', value: 'staging', label: 'staging' },
            { key: 'dev', value: 'dev', label: 'dev' },
          ],
        };
        const entities: Partial<Record<ExplorationEntityKind, string[]>> = {};

        await Promise.all(
          matchedCatalogs.map(async ({ binding, descriptor }) => {
            try {
              const raw = await source.executeTool(descriptor.name, binding.defaultArgs ?? {}, ctx.signal, descriptor.mcpId);
              const options = binding.extractOptions(raw);
              if (options.length > 0) {
                catalogs[binding.catalogKey] = options;
                if (binding.entityKind) entities[binding.entityKind] = options.map((opt) => String(opt.value));
              }
            } catch {
              // Non-fatal: probes degrade to EntityPool + defaults.
            }
          }),
        );

        return { catalogs, entities, summary: `mcp_catalogs:${Object.keys(catalogs).length},tools:${compiledTools.length}` };
      },
      getTools: () => compiledTools,
    };
  }
}
