export enum McpTransport {
  STDIO = 'stdio',
  STREAMABLE_HTTP = 'streamable-http',
}

export const LEGACY_SSE_MCP_TRANSPORT = 'sse';

export type LegacyMcpTransport = typeof LEGACY_SSE_MCP_TRANSPORT;
export type McpTransportInput = McpTransport | LegacyMcpTransport;

export function normalizeMcpTransport(transport: unknown): unknown {
  return transport === LEGACY_SSE_MCP_TRANSPORT ? McpTransport.STREAMABLE_HTTP : transport;
}

export function isRemoteMcpTransport(transport: unknown): boolean {
  return normalizeMcpTransport(transport) === McpTransport.STREAMABLE_HTTP;
}
