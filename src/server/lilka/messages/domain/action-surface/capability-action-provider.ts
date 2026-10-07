import type { ActionCandidate, ActionFieldSchema, ActionProviderId } from '@/server/shared/types/action-surface';
import type { DomainToolSet } from '@/server/shared/types/message-generation.type';
import type { ActionProvider, ProviderContext } from './action-provider';
import { assertNativeDiscoveryAllowed, canGenerateFields, nativeDiscoveryPolicy, readPolicy } from './action-provider';

export function actionToolSchema(tool: DomainToolSet[string]): ActionFieldSchema {
  const schema = tool.inputSchema as
    | {
        jsonSchema?: ActionFieldSchema;
        properties?: Record<string, ActionFieldSchema>;
        required?: string[];
      }
    | undefined;
  return schema?.jsonSchema ?? schema ?? {};
}
export type CapabilityDescriptor = { description: string; schema: ActionFieldSchema };
/** Common JSON-schema materialization only; domain discovery stays in its provider. */
export function materializeCapability(
  providerId: ActionProviderId,
  name: string,
  context: ProviderContext,
  descriptor?: CapabilityDescriptor,
  proxyName = 'execute_tool',
): ActionCandidate[] {
  const remote = descriptor;
  const executor = proxyName;
  const tool = context.tools[name] ?? (remote && context.tools[executor] ? { description: remote.description, inputSchema: remote.schema } : undefined);
  if (!tool) return [];
  const schema = actionToolSchema(tool);
  const fixedArgs: Record<string, unknown> = {};
  const generatedFields: Record<string, ActionFieldSchema> = {};
  let variants: Record<string, unknown>[] = [{}];
  for (const field of schema.required ?? []) {
    const raw = schema.properties?.[field];
    const definition = typeof raw === 'object' ? raw : {};
    if ('const' in definition) fixedArgs[field] = definition.const;
    else if ('default' in definition) fixedArgs[field] = definition.default;
    else if (definition.enum?.length) {
      variants = variants.flatMap((variant) => definition.enum!.slice(0, 4).map((value) => ({ ...variant, [field]: value }))).slice(0, context.maxActions);
    } else if (definition.type === 'boolean') {
      variants = variants
        .flatMap((variant) =>
          [true, false].map((value) => ({
            ...variant,
            [field]: value,
          })),
        )
        .slice(0, context.maxActions);
    } else generatedFields[field] = definition;
  }
  const requiredGeneratedFields = { ...generatedFields };
  if (canGenerateFields(context))
    for (const [field, definition] of Object.entries(schema.properties ?? {})) {
      if (!(field in fixedArgs) && !variants.some((variant) => field in variant) && !(field in generatedFields) && typeof definition === 'object')
        generatedFields[field] = definition;
    }
  if (!canGenerateFields(context) && Object.keys(generatedFields).length) return [];
  const modes =
    !Object.keys(requiredGeneratedFields).length && Object.keys(generatedFields).length
      ? [
          { fields: requiredGeneratedFields, suffix: '' },
          { fields: generatedFields, suffix: ':with-options' },
        ]
      : [{ fields: generatedFields, suffix: '' }];
  return variants
    .flatMap((variant, index) =>
      modes.map(({ fields, suffix }): ActionCandidate => {
        const bound = { ...fixedArgs, ...variant };
        return {
          id: `${providerId}:execute:${name}${variants.length > 1 ? `:${index}` : ''}${suffix}`,
          providerId: providerId,
          choiceKind: 'effect',
          label: `${name}${variants.length > 1 ? ` ${JSON.stringify(variant)}` : ''}${suffix ? ' with generated options' : ''}`,
          description: `${tool.description ?? name}${Object.keys(variant).length ? ` Bound arguments: ${JSON.stringify(variant)}` : ''}`,
          toolName: context.tools[name] ? name : executor,
          fixedArgs: context.tools[name] ? bound : { name, args: bound },
          generatedFields: context.tools[name]
            ? fields
            : Object.keys(fields).length
              ? {
                  args: {
                    type: 'object',
                    properties: fields,
                    required: (schema.required ?? []).filter((field) => field in fields),
                    additionalProperties: false,
                  },
                }
              : {},
          policy: {
            ...readPolicy,
            risk: /write|delete|remove|deploy|commit|execute/.test(name) ? 'medium' : 'low',
            reversible: !/delete|remove|deploy/.test(name),
            ...context.tools[name]?.actionPolicy,
          },
        };
      }),
    )
    .slice(0, context.maxActions);
}
export function discoveryCandidates(providerId: string, label: string, context: ProviderContext): ActionCandidate[] {
  const bound: ActionCandidate = {
    id: `${providerId}:search`,
    providerId,
    choiceKind: 'navigation',
    label,
    description: `Discover ${providerId} capabilities`,
    fixedArgs: { query: context.objective },
    generatedFields: {},
    policy: nativeDiscoveryPolicy(context, providerId === 'mcp' ? 'find_mcp' : 'search_tools'),
  };
  return canGenerateFields(context)
    ? [
        bound,
        {
          ...bound,
          id: `${providerId}:search-query`,
          label: `${label}:query`,
          fixedArgs: {},
          generatedFields: { query: { type: 'string', minLength: 1, maxLength: 1000 } },
        },
      ]
    : [bound];
}
const internal = new Set(['execute_tool', 'execute_mcp', 'search_tools', 'find_mcp', 'search_skills']);
const filesystem = /^(file_|dir_|shell_cat$|cat$|shell_ls$|find_project_folders$)/;
export class CapabilityActionProvider implements ActionProvider {
  readonly id = 'tools' as const;
  private discovered = false;
  private disclosedCatalog = '';
  private catalogKey(context: ProviderContext): string {
    return JSON.stringify([context.objective, Object.keys(context.tools).sort()]);
  }
  private names: string[] = [];
  private descriptors = new Map<string, CapabilityDescriptor>();
  isAvailable(context: ProviderContext): boolean {
    return !!context.tools.search_tools || this.localNames(context).length > 0;
  }
  private localNames(context: ProviderContext): string[] {
    return Object.keys(context.tools).filter(
      (name) =>
        !internal.has(name) && !filesystem.test(name) && !/(^|_)skill/.test(name) && context.tools[name].actionProviderId !== 'mcp' && !/^mcp[_:]/.test(name),
    );
  }
  async observe() {
    return {
      providerId: this.id,
      summary: this.discovered ? `${this.names.length} tool capabilities discovered` : 'Tool discovery required',
    };
  }
  async discover(context: ProviderContext): Promise<ActionCandidate[]> {
    return [
      ...discoveryCandidates(this.id, 'search_tool', context).filter(
        (action) => !this.discovered || this.disclosedCatalog !== this.catalogKey(context) || action.id.endsWith('search-query'),
      ),
      ...(this.discovered ? this.names.flatMap((name) => materializeCapability(this.id, name, context, this.descriptors.get(name))) : []),
    ];
  }
  async validate(action: ActionCandidate, _args: Record<string, unknown>, context: ProviderContext): Promise<void> {
    try {
      const fresh = await this.discover(context);
      if (
        !fresh.some(
          (candidate) =>
            candidate.id === action.id &&
            JSON.stringify(candidate.fixedArgs) === JSON.stringify(action.fixedArgs) &&
            JSON.stringify(candidate.generatedFields) === JSON.stringify(action.generatedFields) &&
            JSON.stringify(candidate.policy) === JSON.stringify(action.policy),
        )
      )
        throw new Error('ACTION_STALE');
    } catch (error) {
      this.discovered = false;
      throw error;
    }
  }
  async execute(_action: ActionCandidate, args: Record<string, unknown>, context: ProviderContext): Promise<unknown> {
    assertNativeDiscoveryAllowed(context, 'search_tools');
    const query = String(args.query ?? context.objective);
    const remote = context.tools.search_tools?.execute
      ? await context.tools.search_tools.execute({ query, include_schema: true }, { abortSignal: context.signal })
      : undefined;
    this.descriptors.clear();
    if (Array.isArray(remote))
      for (const item of remote) {
        if (typeof item !== 'object' || !item || typeof item.name !== 'string') continue;
        this.descriptors.set(item.name, { description: item.description ?? item.name, schema: item.parameters ?? {} });
      }
    const terms = query
      .toLowerCase()
      .split(/\W+/)
      .filter((term) => term.length > 2);
    this.names = [
      ...new Set([...this.localNames(context), ...[...this.descriptors.keys()].filter((name) => !!context.tools[name] || !!context.tools.execute_tool)]),
    ]
      .sort((a, b) => {
        const rank = (name: string) =>
          terms.filter((term) => `${name} ${context.tools[name]?.description ?? this.descriptors.get(name)?.description ?? ''}`.toLowerCase().includes(term))
            .length;
        return rank(b) - rank(a) || a.localeCompare(b);
      })
      .slice(0, context.maxActions);
    this.discovered = true;
    this.disclosedCatalog = this.catalogKey(context);
    return { discovery: true, providerId: this.id, capabilities: this.names, result: remote };
  }
}
