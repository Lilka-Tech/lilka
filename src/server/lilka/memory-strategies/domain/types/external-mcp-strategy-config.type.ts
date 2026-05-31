import type { ExternalMcpProviderId } from '../../outbound/config/external-mcp-providers.config';

export type ExternalMcpStrategyConfig = {
  provider?: ExternalMcpProviderId | string | null;
  mcpId?: string | null;
  mcpName?: string | null;
  searchToolName?: string | null;
  readToolName?: string | null;
  searchSourceToolName?: string | null;
  readSourceToolName?: string | null;
  searchLimit?: number | null;
};
