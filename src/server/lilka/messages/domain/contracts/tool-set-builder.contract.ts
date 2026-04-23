import type { ToolPermissionInput, ToolSetBuildOptions } from '../dtos/messages.dto';

// biome-ignore lint/suspicious/noExplicitAny: loose signature keeps this SDK-agnostic; adapters narrow to the real tool type at the SDK boundary.
type DomainToolExecute = (...args: any[]) => unknown | Promise<unknown>;

export type DomainToolSet = Record<
  string,
  {
    description?: string;
    inputSchema: unknown;
    execute?: DomainToolExecute;
  }
>;

export abstract class ToolSetBuilderContract {
  abstract buildToolSet(permissions: ToolPermissionInput[], options?: ToolSetBuildOptions): DomainToolSet;
}
