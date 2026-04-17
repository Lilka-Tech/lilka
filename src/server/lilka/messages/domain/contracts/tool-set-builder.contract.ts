import type { ToolPermissionInput, ToolSetBuildOptions } from '../types/tool-set-builder.type';

/**
 * Structural shape of the SDK runtime tool set, expressed without importing
 * SDK types so the domain stays SDK-agnostic. The Vercel AI SDK's `ToolSet`
 * is structurally compatible with this shape, so outbound adapters can
 * narrow to `ToolSet` at the SDK boundary with a safe cast.
 */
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

/**
 * Contract for constructing the SDK runtime tool set.
 *
 * The concrete builder lives in the outbound layer because it depends on
 * the AI SDK's `tool()` / `jsonSchema()` runtime factories. The return
 * type is the structural `DomainToolSet` so the domain stays free of SDK
 * types — outbound callers narrow to `ToolSet` at the boundary.
 */
export abstract class ToolSetBuilderContract {
  abstract buildToolSet(permissions: ToolPermissionInput[], options?: ToolSetBuildOptions): DomainToolSet;
}
