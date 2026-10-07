import type { McpTool } from '../entities/mcp.entity';
import type { McpActionSurfaceExpansion } from '../schemas/mcp-action-surface-expansion.schema';

const LIST_NAME = /^(list|search|find|enumerate|browse|query)_/i;
const ACTION_NAME = /^(read|get|open|fetch|load|show|view)_/i;

function schemaProperties(tool: McpTool): Record<string, unknown> {
  const schema = tool.parametersSchema;
  if (!schema || typeof schema !== 'object') return {};
  return ((schema as { properties?: Record<string, unknown> }).properties ?? {}) as Record<string, unknown>;
}

function inferPagination(listTool: McpTool): McpActionSurfaceExpansion['pagination'] {
  const props = schemaProperties(listTool);
  for (const cursorArg of ['cursor', 'pageToken', 'nextCursor', 'page', 'offset']) {
    if (props[cursorArg]) {
      return { cursorArg, nextPath: '$.nextCursor' };
    }
  }
  return undefined;
}

function inferItemField(actionTool: McpTool): { itemField: string; argKey: string } {
  const props = Object.keys(schemaProperties(actionTool));
  const argKey = props.find((key) => /path|file|uri|url|id|name|key/i.test(key)) ?? props[0] ?? 'id';
  let itemField = 'id';
  if (/path|file|uri|url/i.test(argKey)) itemField = 'path';
  else if (/name|title|label/i.test(argKey)) itemField = 'name';
  else if (/id|key/i.test(argKey)) itemField = 'id';
  return { itemField, argKey };
}

function expansionIdFromToolName(name: string): string {
  return name
    .replace(/[^a-z0-9]+/gi, '_')
    .replace(/^_+|_+$/g, '')
    .toLowerCase()
    .slice(0, 64);
}

function pickActionTool(tools: McpTool[], listTool: McpTool): McpTool | undefined {
  const actionTools = tools.filter((tool) => tool.name !== listTool.name && ACTION_NAME.test(tool.name));
  const ranked = [
    ...actionTools.filter((tool) => /read_/i.test(tool.name)),
    ...actionTools.filter((tool) => /get_/i.test(tool.name)),
    ...actionTools.filter((tool) => /open_/i.test(tool.name)),
    ...actionTools,
  ];
  return ranked[0];
}

/** Builds list→item expansions from cataloged MCP tools (no manual JSON). */
export function inferMcpActionSurfaceExpansions(tools: McpTool[]): McpActionSurfaceExpansion[] {
  const expansions: McpActionSurfaceExpansion[] = [];
  const usedIds = new Set<string>();
  for (const listTool of tools) {
    if (!LIST_NAME.test(listTool.name)) continue;
    const actionTool = pickActionTool(tools, listTool);
    if (!actionTool) continue;
    const expansionId = expansionIdFromToolName(listTool.name);
    if (!expansionId || usedIds.has(expansionId)) continue;
    usedIds.add(expansionId);
    const { itemField, argKey } = inferItemField(actionTool);
    expansions.push({
      expansionId,
      listTool: listTool.name,
      listArgs: {},
      itemsPath: '$.items',
      pagination: inferPagination(listTool),
      materialize: {
        label: `{item.${itemField}}`,
        description: actionTool.description?.slice(0, 240) || `{item.${itemField}}`,
        fixedArgs: {
          name: actionTool.name,
          args: { [argKey]: `{item.${itemField}}` },
        },
      },
      actions: [{ actionId: 'run', executeTool: 'execute_mcp' }],
    });
  }
  return expansions.slice(0, 16);
}
