import type { McpExpansionBinding } from '@/server/lilka/mcps/domain/schemas/mcp-action-surface-expansion.schema';
import type { ActionCandidate } from '@/server/shared/types/action-surface';
import type { ActionProvider, ProviderContext } from './action-provider';
import { assertNativeDiscoveryAllowed } from './action-provider';
import { readListCursor, resolveListShape } from './mcp-expansion-list-ingest';
import { extractExpansionItems, materializeExpansionActions, mcpExpansionProviderId } from './mcp-expansion-materialize';

const MAX_EXPANSION_PAGES = 20;

export class McpExpansionActionProvider implements ActionProvider {
  readonly id: string;
  private discovered = false;
  private items: unknown[] = [];
  private loadError?: string;

  constructor(private readonly binding: McpExpansionBinding) {
    this.id = mcpExpansionProviderId(binding.mcpId, binding.expansion.expansionId);
  }

  isAvailable(context: ProviderContext): boolean {
    return !!context.tools.execute_mcp?.execute;
  }

  async observe() {
    if (this.loadError) {
      return { providerId: this.id, summary: `${this.binding.mcpName}: ${this.loadError}`, error: this.loadError };
    }
    return {
      providerId: this.id,
      summary: this.discovered
        ? `${this.items.length} ${this.binding.expansion.expansionId} choices from ${this.binding.mcpName}`
        : `Loading ${this.binding.expansion.listTool} from ${this.binding.mcpName}`,
    };
  }

  async discover(context: ProviderContext): Promise<ActionCandidate[]> {
    if (!this.discovered) await this.ensureListLoaded(context);
    if (!this.discovered) return [];
    return materializeExpansionActions({
      providerId: this.id,
      expansion: this.binding.expansion,
      items: this.items,
      maxActions: context.maxActions,
    });
  }

  acceptResult(action: ActionCandidate, args: Record<string, unknown>, result: unknown): void {
    if (!this.isListEffect(action, args)) return;
    this.ingestPages(result, Number.POSITIVE_INFINITY, false);
  }

  async execute(action: ActionCandidate, args: Record<string, unknown>, context: ProviderContext): Promise<unknown> {
    if (!this.isListEffect(action, args)) throw new Error('ACTION_EXPANSION_UNSUPPORTED');
    assertNativeDiscoveryAllowed(context, 'execute_mcp');
    await this.ensureListLoaded(context);
    return { discovery: true, providerId: this.id, itemCount: this.items.length };
  }

  private isListEffect(action: ActionCandidate, args: Record<string, unknown>): boolean {
    const toolName = typeof args.name === 'string' ? args.name : undefined;
    return action.toolName === 'execute_mcp' && toolName === this.binding.expansion.listTool;
  }

  private async ensureListLoaded(context: ProviderContext): Promise<void> {
    if (this.discovered) return;
    const executor = context.tools.execute_mcp?.execute;
    if (!executor) {
      this.loadError = 'execute_mcp unavailable';
      return;
    }
    const pagination = this.binding.expansion.pagination;
    const cursorArg = pagination?.cursorArg;
    let cursor: unknown;
    const cap = Math.max(1, context.maxActions);
    try {
      for (let page = 0; page < MAX_EXPANSION_PAGES && this.items.length < cap; page++) {
        const listArgs = {
          ...(this.binding.expansion.listArgs ?? {}),
          ...(cursorArg && cursor !== undefined ? { [cursorArg]: cursor } : {}),
        };
        const raw = await executor({ name: this.binding.expansion.listTool, args: listArgs }, { abortSignal: context.signal });
        const parsed = parseResult(raw);
        const shape = resolveListShape(parsed, this.binding.expansion);
        const batch = extractExpansionItems(parsed, shape.itemsPath);
        this.items = [...this.items, ...batch].slice(0, cap);
        cursor = readListCursor(parsed, shape.nextPath ?? pagination?.nextPath);
        if (!cursor) break;
      }
      this.discovered = this.items.length > 0;
      if (!this.discovered) this.loadError = `No items from ${this.binding.expansion.listTool}`;
    } catch (error) {
      this.loadError = error instanceof Error ? error.message : 'List load failed';
    }
  }

  private ingestPages(result: unknown, maxItems: number, append: boolean): void {
    const parsed = parseResult(result);
    const shape = resolveListShape(parsed, this.binding.expansion);
    const pageItems = extractExpansionItems(parsed, shape.itemsPath);
    this.items = append ? [...this.items, ...pageItems].slice(0, maxItems) : pageItems.slice(0, maxItems);
    this.discovered = this.items.length > 0;
    if (this.discovered) this.loadError = undefined;
  }
}

function parseResult(raw: unknown): unknown {
  if (typeof raw !== 'string') return raw;
  try {
    return JSON.parse(raw);
  } catch {
    return raw;
  }
}
