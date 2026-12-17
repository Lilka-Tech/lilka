import type { McpExplorationPreview, McpExplorationProfileConfig } from '@/server/shared/types/decision-exploration';

const MUTATING_MCP_TOOL_VERB =
  /(?:^|[_:-])(create|update|delete|remove|destroy|write|edit|patch|put|post|exec|execute|run|kill|drop|deploy|send|publish|trigger|mute|unmute|disable|enable|approve|revoke|rotate|reset|set|add|cancel|start|stop|restart|merge|push|commit|apply|install|uninstall)(?:$|[_:-])/i;

const READONLY_MCP_TOOL_VERB =
  /(?:^|[_:-])(list|get|search|query|find|read|describe|fetch|inspect|show|count|aggregate|tail|lookup|check|status|view|stat|diff|log|logs|trace|traces|span|spans|monitor|monitors|metric|metrics|catalog)(?:$|[_:-])/i;

export interface PreviewableMcpToolDescriptor {
  readonly mcpId?: string;
  readonly mcpName?: string;
  readonly name: string;
  readonly sourceName?: string;
  readonly description?: string;
  readonly parametersSchema?: Record<string, unknown>;
  readonly readOnlyHint?: boolean;
}

export type McpToolReadOnlyDecision =
  | { readonly allowed: true }
  | { readonly allowed: false; readonly reason: 'mutating_verb' | 'explicitly_blocked' | 'non_readonly_heuristic' };

/**
 * Compiles a user-provided glob/substring pattern safely without throwing or ReDoS.
 */
export function matchToolPattern(pattern: string, toolName: string): boolean {
  const trimmed = pattern.trim();
  if (!trimmed) return false;
  const escaped = trimmed.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
  return new RegExp(escaped, 'i').test(toolName);
}

/**
 * Classifies whether an MCP tool is permitted for read-only System 1 exploration.
 * `MUTATING_MCP_TOOL_VERB` is a hard, non-overridable safety guard.
 */
export function classifyMcpToolReadOnly(descriptor: PreviewableMcpToolDescriptor, profile?: McpExplorationProfileConfig | null): McpToolReadOnlyDecision {
  const sourceName = descriptor.sourceName ?? descriptor.name;
  const names = [descriptor.name, sourceName].filter(Boolean);

  if (names.some((n) => MUTATING_MCP_TOOL_VERB.test(n))) {
    return { allowed: false, reason: 'mutating_verb' };
  }
  if (profile?.blockedTools?.some((pattern) => names.some((n) => matchToolPattern(pattern, n)))) {
    return { allowed: false, reason: 'explicitly_blocked' };
  }
  if (profile?.readOnlyToolAllowlist?.some((pattern) => names.some((n) => matchToolPattern(pattern, n)))) {
    return { allowed: true };
  }
  if (descriptor.readOnlyHint === true || names.some((n) => READONLY_MCP_TOOL_VERB.test(n))) {
    return { allowed: true };
  }
  return { allowed: false, reason: 'non_readonly_heuristic' };
}

function isDatadogLikeDescriptor(descriptor: PreviewableMcpToolDescriptor): boolean {
  const haystack = `${descriptor.mcpName ?? ''} ${descriptor.name} ${descriptor.sourceName ?? ''}`.toLowerCase();
  return haystack.includes('datadog') || haystack.startsWith('dd_') || haystack.includes('_dd_');
}

const DATADOG_PREVIEW_CATALOGS: ReadonlyArray<{ catalogKey: string; matcher: RegExp }> = [
  { catalogKey: 'dd_services', matcher: /(?:list|get|search).*(?:service|catalog)/i },
  { catalogKey: 'dd_monitors', matcher: /(?:list|get|search).*monitor/i },
  { catalogKey: 'dd_hosts', matcher: /(?:list|get|search).*host/i },
];

const DATADOG_PREVIEW_TOOLS: ReadonlyArray<{
  id: string;
  role: 'catalog' | 'probe' | 'inspect' | 'triage';
  matcher: RegExp;
  params: string[];
}> = [
  {
    id: 'dd_search_logs',
    role: 'probe',
    matcher: /(?:search|query|list|get).*log/i,
    params: ['service', 'env', 'status', 'timeframe', 'focus', 'traceId', 'limit', 'query'],
  },
  {
    id: 'dd_search_traces',
    role: 'probe',
    matcher: /(?:search|query|list).*(?:trace|span)/i,
    params: ['service', 'env', 'status', 'minDurationMs', 'endpoint', 'timeframe', 'limit', 'query'],
  },
  { id: 'dd_get_trace', role: 'inspect', matcher: /(?:get|fetch|inspect|read).*(?:trace|span)/i, params: ['traceId'] },
  { id: 'dd_list_monitors', role: 'probe', matcher: /(?:list|search|get).*monitor/i, params: ['state', 'service', 'env'] },
  { id: 'dd_query_metrics', role: 'probe', matcher: /(?:query|get|fetch).*metric/i, params: ['metric', 'aggregator', 'service', 'env', 'timeframe', 'query'] },
];

function partitionPreviewTools(
  tools: readonly PreviewableMcpToolDescriptor[],
  profile: McpExplorationProfileConfig | null,
): { readOnlyDescriptors: PreviewableMcpToolDescriptor[]; blockedTools: McpExplorationPreview['blockedTools'] } {
  const readOnlyDescriptors: PreviewableMcpToolDescriptor[] = [];
  const blockedTools: McpExplorationPreview['blockedTools'] = [];
  for (const tool of tools) {
    const decision = classifyMcpToolReadOnly(tool, profile);
    if (decision.allowed) readOnlyDescriptors.push(tool);
    else blockedTools.push({ name: tool.name, sourceName: tool.sourceName ?? tool.name, reason: decision.reason });
  }
  return { readOnlyDescriptors, blockedTools };
}

function collectCustomPreview(
  descriptors: readonly PreviewableMcpToolDescriptor[],
  profile: McpExplorationProfileConfig,
  claimed: Set<string>,
  catalogKeys: Set<string>,
  out: McpExplorationPreview['readOnlyTools'],
): void {
  for (const cat of profile.catalogBindings) {
    const match = descriptors.find((d) => matchToolPattern(cat.toolPattern, d.sourceName ?? d.name));
    if (match) {
      claimed.add(match.name);
      catalogKeys.add(cat.catalogKey);
    }
  }
  for (const tb of profile.toolBindings) {
    const match = descriptors.find((d) => !claimed.has(d.name) && matchToolPattern(tb.toolPattern, d.sourceName ?? d.name));
    if (!match) continue;
    claimed.add(match.name);
    out.push({
      name: match.name,
      sourceName: match.sourceName ?? match.name,
      compiledToolId: tb.id,
      role: tb.role,
      source: 'custom_profile',
      parameterNames: [...tb.parameters.map((p) => p.name), ...(tb.composedQuery ? [tb.composedQuery.targetArg] : [])],
    });
  }
}

function collectDatadogPreview(
  descriptors: readonly PreviewableMcpToolDescriptor[],
  claimed: Set<string>,
  catalogKeys: Set<string>,
  out: McpExplorationPreview['readOnlyTools'],
): void {
  catalogKeys.add('dd_envs');
  for (const cat of DATADOG_PREVIEW_CATALOGS) {
    const match = descriptors.find((d) => !claimed.has(d.name) && cat.matcher.test(d.sourceName ?? d.name));
    if (match) {
      claimed.add(match.name);
      catalogKeys.add(cat.catalogKey);
    }
  }
  for (const tb of DATADOG_PREVIEW_TOOLS) {
    const match = descriptors.find((d) => !claimed.has(d.name) && tb.matcher.test(d.sourceName ?? d.name));
    if (!match) continue;
    claimed.add(match.name);
    out.push({
      name: match.name,
      sourceName: match.sourceName ?? match.name,
      compiledToolId: tb.id,
      role: tb.role,
      source: 'datadog_preset',
      parameterNames: tb.params,
    });
  }
}

function collectAutoSchemaPreview(
  descriptors: readonly PreviewableMcpToolDescriptor[],
  claimed: ReadonlySet<string>,
  out: McpExplorationPreview['readOnlyTools'],
): void {
  for (const descriptor of descriptors) {
    if (claimed.has(descriptor.name)) continue;
    const rawProps = descriptor.parametersSchema?.properties;
    const props = rawProps && typeof rawProps === 'object' ? (rawProps as Record<string, unknown>) : {};
    out.push({
      name: descriptor.name,
      sourceName: descriptor.sourceName ?? descriptor.name,
      compiledToolId: `mcp_probe_${descriptor.name.replace(/[^A-Za-z0-9_.-]/g, '_').slice(0, 80)}`,
      role: 'probe',
      source: 'auto_schema',
      parameterNames: Object.keys(props),
    });
  }
}

/**
 * Pure, side-effect-free preview of how an MCP server's discovered tools compile into
 * System 1 read-only exploration facets.
 */
export function buildMcpExplorationPreview(input: {
  readonly mcpId: string;
  readonly mcpName: string;
  readonly tools: readonly PreviewableMcpToolDescriptor[];
  readonly profile?: McpExplorationProfileConfig | null;
}): McpExplorationPreview {
  const profile = input.profile ?? null;
  if (profile?.enabled === false) {
    return {
      mcpId: input.mcpId,
      mcpName: input.mcpName,
      enabled: false,
      activeProfile: 'disabled',
      readOnlyTools: [],
      blockedTools: input.tools.map((t) => ({ name: t.name, sourceName: t.sourceName ?? t.name, reason: 'explicitly_blocked' })),
      catalogKeys: [],
    };
  }

  const { readOnlyDescriptors, blockedTools } = partitionPreviewTools(input.tools, profile);
  const claimed = new Set<string>();
  const readOnlyTools: McpExplorationPreview['readOnlyTools'] = [];
  const catalogKeys = new Set<string>();

  const hasCustomBindings = Boolean((profile?.catalogBindings.length ?? 0) > 0 || (profile?.toolBindings.length ?? 0) > 0);
  const useDatadog =
    profile?.preset === 'datadog' ||
    ((profile?.preset ?? 'auto') === 'auto' && readOnlyDescriptors.some((d) => isDatadogLikeDescriptor({ ...d, mcpName: input.mcpName })));

  if (hasCustomBindings && profile) collectCustomPreview(readOnlyDescriptors, profile, claimed, catalogKeys, readOnlyTools);
  if (useDatadog) collectDatadogPreview(readOnlyDescriptors, claimed, catalogKeys, readOnlyTools);
  collectAutoSchemaPreview(readOnlyDescriptors, claimed, readOnlyTools);

  const activeProfile: McpExplorationPreview['activeProfile'] =
    profile?.preset === 'custom' || readOnlyTools.some((t) => t.source === 'custom_profile') ? 'custom' : useDatadog ? 'datadog' : 'auto_schema';

  return { mcpId: input.mcpId, mcpName: input.mcpName, enabled: true, activeProfile, readOnlyTools, blockedTools, catalogKeys: [...catalogKeys] };
}
