import type { McpActionSurfaceExpansion } from '@/server/lilka/mcps/domain/schemas/mcp-action-surface-expansion.schema';
import { extractExpansionItems, readJsonPath } from './mcp-expansion-materialize';

const ITEM_PATH_CANDIDATES = ['$.items', '$.files', '$.data', '$.results', '$.entries', '$.records', '$'];

const NEXT_PATH_CANDIDATES = ['$.nextCursor', '$.nextPageToken', '$.next', '$.pagination.next', '$.meta.nextCursor'];

export type ResolvedListShape = {
  itemsPath: string;
  nextPath?: string;
};

export function resolveListShape(parsed: unknown, configured: McpActionSurfaceExpansion): ResolvedListShape {
  for (const path of [configured.itemsPath, ...ITEM_PATH_CANDIDATES]) {
    const items = extractExpansionItems(parsed, path);
    if (items.length) {
      let nextPath = configured.pagination?.nextPath;
      if (configured.pagination) {
        for (const candidate of [nextPath, ...NEXT_PATH_CANDIDATES].filter(Boolean)) {
          const cursor = readJsonPath(parsed, candidate!);
          if (cursor !== undefined && cursor !== null && cursor !== '') {
            return { itemsPath: path, nextPath: candidate };
          }
        }
      }
      return { itemsPath: path, nextPath };
    }
  }
  return { itemsPath: configured.itemsPath };
}

export function readListCursor(parsed: unknown, nextPath?: string): unknown {
  if (!nextPath) return undefined;
  const cursor = readJsonPath(parsed, nextPath.startsWith('$') ? nextPath : `$.${nextPath}`);
  if (cursor === undefined || cursor === null || cursor === '') return undefined;
  return cursor;
}
