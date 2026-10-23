import type { ToolExecutionScope } from '../types/tool.types';

/**
 * Resolves a declarative HTTP auth reference inside the trusted server boundary.
 * Implementations must not return reference values to tool callers or exports.
 */
export abstract class HttpAuthBindingResolverContract {
  abstract resolve(ref: string, scope?: ToolExecutionScope): Promise<string>;
}
