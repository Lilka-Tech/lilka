import { McpTransport } from '@/server/shared/enums/tools/mcp-transport.enum';

export type ExternalMcpProviderId = 'mempalace';

export type ExternalMcpProviderDefinition = {
  id: ExternalMcpProviderId;
  mcpName: string;
  transport: McpTransport;
  command: string;
  args: string[];
  searchSourceToolName: string;
  readSourceToolName?: string;
};

export const MEMPALACE_PROVIDER: ExternalMcpProviderDefinition = {
  id: 'mempalace',
  mcpName: 'MemPalace',
  transport: McpTransport.STDIO,
  command: 'bunx',
  args: ['-y', '@mempalace/core', 'mcp'],
  searchSourceToolName: 'mempalace_search',
  readSourceToolName: 'mempalace_status',
};

export const EXTERNAL_MCP_PROVIDERS: Record<ExternalMcpProviderId, ExternalMcpProviderDefinition> = {
  mempalace: MEMPALACE_PROVIDER,
};

export const DEFAULT_EXTERNAL_MCP_PROVIDER_ID: ExternalMcpProviderId = 'mempalace';
