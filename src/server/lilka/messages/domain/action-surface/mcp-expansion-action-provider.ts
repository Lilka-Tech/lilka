import type { McpExpansionBinding } from '@/server/lilka/mcps/domain/schemas/mcp-action-surface-expansion.schema';
import type { ActionCandidate } from '@/server/shared/types/action-surface';
import type { ActionProvider, ProviderContext } from './action-provider';
import { assertNativeDiscoveryAllowed, nativeDiscoveryPolicy } from './action-provider';
import { extractExpansionItems, materializeExpansionActions, mcpExpansionProviderId } from './mcp-expansion-materialize';

export class McpExpansionActionProvider implements ActionProvider {
  readonly id: string;
  private discovered = false;
  private items: unknown[] = [];

  constructor(private readonly binding: McpExpansionBinding) {
    this.id = mcpExpansionProviderId(binding.mcpId, binding.expansion.expansionId);
  }

  isAvailable(context: ProviderContext): boolean {
    return !!context.tools.execute_mcp?.execute;
  }

  async observe() {
    return {
      providerId: this.id,
      summary: this.discovered
        ? `${this.items.length} ${this.binding.expansion.expansionId} items from ${this.binding.mcpName}`
        : `${this.binding.mcpName} expansion discovery required`,
    };
  }

  async discover(context: ProviderContext): Promise<ActionCandidate[]> {
    if (!this.discovered) {
      return [
        {
          id: `${this.id}:discover`,
          providerId: this.id,
          label: `list:${this.binding.expansion.expansionId}`,
          description: `List items for ${this.binding.mcpName} via ${this.binding.expansion.listTool}`,
          toolName: 'execute_mcp',
          fixedArgs: {
            name: this.binding.expansion.listTool,
            args: this.binding.expansion.listArgs ?? {},
          },
          generatedFields: {},
          policy: nativeDiscoveryPolicy(context, 'execute_mcp'),
        },
      ];
    }
    return materializeExpansionActions({
      providerId: this.id,
      expansion: this.binding.expansion,
      items: this.items,
      maxActions: context.maxActions,
    });
  }

  async execute(_action: ActionCandidate, args: Record<string, unknown>, context: ProviderContext): Promise<unknown> {
    assertNativeDiscoveryAllowed(context, 'execute_mcp');
    const executor = context.tools.execute_mcp?.execute;
    if (!executor) throw new Error('ACTION_TOOL_REMOVED');
    const listArgs = (args.args as Record<string, unknown> | undefined) ?? this.binding.expansion.listArgs ?? {};
    const result = await executor({ name: this.binding.expansion.listTool, args: listArgs }, { abortSignal: context.signal });
    this.items = extractExpansionItems(result, this.binding.expansion.itemsPath).slice(0, context.maxActions);
    this.discovered = true;
    return { discovery: true, providerId: this.id, itemCount: this.items.length, result };
  }
}
