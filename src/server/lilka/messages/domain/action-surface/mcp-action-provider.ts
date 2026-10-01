import type { ActionCandidate } from '@/server/shared/types/action-surface';
import type { ActionProvider, ProviderContext } from './action-provider';
import { assertNativeDiscoveryAllowed } from './action-provider';
import { type CapabilityDescriptor, discoveryCandidates, materializeCapability } from './capability-action-provider';
/** MCP owns server discovery and remote schema snapshots independently of local tools. */
export class McpActionProvider implements ActionProvider {
  readonly id = 'mcp' as const;
  private discovered = false;
  private disclosedCatalog = '';
  private catalogKey(context: ProviderContext): string {
    return JSON.stringify([context.objective, Object.keys(context.tools).sort()]);
  }
  private names: string[] = [];
  private descriptors = new Map<string, CapabilityDescriptor>();
  private localNames(context: ProviderContext): string[] {
    return Object.entries(context.tools)
      .filter(([name, tool]) => tool.actionProviderId === 'mcp' || /^mcp[_:]/.test(name))
      .map(([name]) => name);
  }
  isAvailable(context: ProviderContext): boolean {
    return !!context.tools.find_mcp || this.localNames(context).length > 0;
  }
  async observe() {
    return {
      providerId: this.id,
      summary: this.discovered ? `${this.names.length} MCP capabilities discovered` : 'MCP discovery required',
    };
  }
  async discover(context: ProviderContext): Promise<ActionCandidate[]> {
    return [
      ...discoveryCandidates(this.id, 'search_mcp', context).filter(
        (action) => !this.discovered || this.disclosedCatalog !== this.catalogKey(context) || action.id.endsWith('search-query'),
      ),
      ...(this.discovered ? this.names.flatMap((name) => materializeCapability(this.id, name, context, this.descriptors.get(name), 'execute_mcp')) : []),
    ];
  }
  async validate(action: ActionCandidate, _args: Record<string, unknown>, context: ProviderContext): Promise<void> {
    try {
      const name = action.toolName === 'execute_mcp' ? String(action.fixedArgs.name) : action.toolName;
      if (!name) throw new Error('ACTION_MCP_REMOVED');
      assertNativeDiscoveryAllowed(context, 'find_mcp');
      if (context.tools.find_mcp?.execute) {
        const result = await context.tools.find_mcp.execute({ query: name, include_schema: true }, { abortSignal: context.signal });
        const descriptor = Array.isArray(result) ? result.find((item) => typeof item === 'object' && item && item.name === name) : undefined;
        if (!descriptor) throw new Error('ACTION_MCP_REMOVED');
        const previous = this.descriptors.get(name);
        if (previous && JSON.stringify(previous.schema) !== JSON.stringify(descriptor.parameters ?? {})) throw new Error('ACTION_STALE');
      }
      const fresh = await this.discover(context);
      if (
        !fresh.some(
          (candidate) =>
            candidate.id === action.id &&
            JSON.stringify(candidate.fixedArgs) === JSON.stringify(action.fixedArgs) &&
            JSON.stringify(candidate.generatedFields) === JSON.stringify(action.generatedFields),
        )
      )
        throw new Error('ACTION_STALE');
    } catch (error) {
      this.discovered = false;
      throw error;
    }
  }
  async execute(_action: ActionCandidate, args: Record<string, unknown>, context: ProviderContext): Promise<unknown> {
    assertNativeDiscoveryAllowed(context, 'find_mcp');
    const query = String(args.query ?? context.objective);
    const result = context.tools.find_mcp?.execute
      ? await context.tools.find_mcp.execute({ query, include_schema: true }, { abortSignal: context.signal })
      : undefined;
    this.descriptors.clear();
    if (Array.isArray(result))
      for (const item of result) {
        if (typeof item !== 'object' || !item || typeof item.name !== 'string') continue;
        this.descriptors.set(item.name, { description: item.description ?? item.name, schema: item.parameters ?? {} });
      }
    this.names = [
      ...new Set([...this.localNames(context), ...[...this.descriptors.keys()].filter((name) => !!context.tools[name] || !!context.tools.execute_mcp)]),
    ].slice(0, context.maxActions);
    this.discovered = true;
    this.disclosedCatalog = this.catalogKey(context);
    return { discovery: true, providerId: this.id, capabilities: this.names, result };
  }
}
