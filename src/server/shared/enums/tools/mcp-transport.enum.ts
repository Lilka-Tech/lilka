export enum McpTransport {
  STDIO = 'stdio',
  STREAMABLE_HTTP = 'streamable-http',
}

export function isRemoteMcpTransport(transport: unknown): boolean {
  return transport === McpTransport.STREAMABLE_HTTP;
}
