import type { ToolSearchResult } from '@/server/lilka/tools/domain/types/tool-search-result.type';
import type { Result } from '@/server/shared/types/result-helper.type';

export abstract class ToolDiscoveryContract {
  abstract search(query: string, includeSchema: boolean, permissions: string[]): Result<ToolSearchResult[]>;
  abstract execute(name: string, args: Record<string, unknown>, permissions: string[]): Promise<Result<unknown>>;
}
