import type { McpExplorationProfileConfig } from '@/server/shared/types/decision-exploration';

export interface McpFacetToolDescriptor {
  readonly mcpId?: string;
  readonly mcpName?: string;
  readonly name: string;
  readonly sourceName?: string;
  readonly description: string;
  readonly parametersSchema: Record<string, unknown>;
  readonly readOnlyHint?: boolean;
  readonly explorationProfile?: McpExplorationProfileConfig | null;
}

export abstract class McpFacetSourceContract {
  abstract listPermittedTools(permittedMcpNames: readonly string[]): Promise<McpFacetToolDescriptor[]>;
  abstract executeTool(name: string, args: Record<string, unknown>, signal?: AbortSignal, mcpId?: string): Promise<unknown>;
}
