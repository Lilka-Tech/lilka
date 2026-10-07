import type {
  McpActionSurfaceExpansion,
  McpExpansionActionBinding,
  McpExpansionMaterializeTemplate,
} from '@/server/lilka/mcps/domain/schemas/mcp-action-surface-expansion.schema';
import type { ActionCandidate } from '@/server/shared/types/action-surface';
import { readPolicy } from './action-provider';

const ITEM_PLACEHOLDER = /^\{item(?:\.([a-zA-Z0-9_.]+))?\}$/;

function pathSegments(path: string): string[] {
  if (path === '$') return [];
  if (path.startsWith('$.')) return path.slice(2).split('.').filter(Boolean);
  if (path.startsWith('$')) return [];
  return [path];
}

export function readJsonPath(data: unknown, path: string): unknown {
  let current: unknown = data;
  for (const segment of pathSegments(path)) {
    if (current == null || typeof current !== 'object') return undefined;
    current = (current as Record<string, unknown>)[segment];
  }
  return current;
}

export function extractExpansionItems(data: unknown, itemsPath: string): unknown[] {
  if (itemsPath === '$') return Array.isArray(data) ? data : [];
  const current = readJsonPath(data, itemsPath.startsWith('$') ? itemsPath : `$.${itemsPath}`);
  return Array.isArray(current) ? current : [];
}

function readItemPath(item: unknown, path: string): unknown {
  if (!path) return item;
  let current: unknown = item;
  for (const segment of path.split('.')) {
    if (current == null || typeof current !== 'object') return undefined;
    current = (current as Record<string, unknown>)[segment];
  }
  return current;
}

export function interpolateExpansionTemplate(value: unknown, item: unknown): unknown {
  if (typeof value === 'string') {
    const exact = value.match(ITEM_PLACEHOLDER);
    if (exact) return readItemPath(item, exact[1] ?? '');
    return value.replace(/\{item(?:\.([a-zA-Z0-9_.]+))?\}/g, (_, path: string | undefined) => {
      const resolved = readItemPath(item, path ?? '');
      return resolved === undefined || resolved === null ? '' : String(resolved);
    });
  }
  if (Array.isArray(value)) return value.map((entry) => interpolateExpansionTemplate(entry, item));
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, interpolateExpansionTemplate(entry, item)]));
  }
  return value;
}

export function materializeExpansionActions(input: {
  providerId: string;
  expansion: McpActionSurfaceExpansion;
  items: unknown[];
  maxActions: number;
  actions?: McpExpansionActionBinding[];
  template?: McpExpansionMaterializeTemplate;
}): ActionCandidate[] {
  const template = input.template ?? input.expansion.materialize;
  const bindings = input.actions ?? input.expansion.actions;
  const candidates: ActionCandidate[] = [];
  for (const [index, item] of input.items.entries()) {
    for (const binding of bindings) {
      const itemTemplate = binding.materialize ?? template;
      candidates.push({
        id: `${input.providerId}:item:${index}:${binding.actionId}`,
        providerId: input.providerId,
        choiceKind: 'effect',
        label: String(interpolateExpansionTemplate(itemTemplate.label, item)),
        description: String(interpolateExpansionTemplate(itemTemplate.description, item)),
        toolName: binding.executeTool,
        fixedArgs: interpolateExpansionTemplate(itemTemplate.fixedArgs, item) as Record<string, unknown>,
        generatedFields: {},
        policy: readPolicy,
      });
      if (candidates.length >= input.maxActions) return candidates;
    }
  }
  return candidates;
}

export function mcpExpansionProviderId(mcpId: string, expansionId: string): string {
  return `mcp-exp:${mcpId}:${expansionId}`;
}
