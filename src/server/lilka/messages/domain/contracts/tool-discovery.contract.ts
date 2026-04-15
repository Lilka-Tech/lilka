import type { Result } from '@/server/shared/helpers/result.helper';

export abstract class ToolDiscoveryContract {
  abstract search(query: string, includeSchema: boolean, permissions: string[]): Result<any[]>;
  abstract execute(
    name: string,
    args: Record<string, unknown>,
    permissions: string[],
  ): Promise<Result<unknown>>;
}
