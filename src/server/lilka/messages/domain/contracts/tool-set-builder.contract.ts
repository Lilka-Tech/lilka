import type { ToolPermissionInput, ToolSetBuildOptions } from '../types/tool-set-builder.type';

/**
 * Contract for constructing the SDK runtime tool set.
 *
 * The concrete builder lives in the outbound layer because it depends on
 * the AI SDK's `tool()` / `jsonSchema()` runtime factories. The return
 * type is intentionally `unknown` so the domain stays free of SDK types
 * — callers in the outbound layer narrow to `ToolSet` at the boundary.
 */
export abstract class ToolSetBuilderContract {
  abstract buildToolSet(permissions: ToolPermissionInput[], options?: ToolSetBuildOptions): unknown;
}
