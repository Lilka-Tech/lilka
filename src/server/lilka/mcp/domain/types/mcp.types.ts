export interface McpCreateData {
  name: string;
  transport: 'sse' | 'stdio';
  command?: string;
  args?: string[];
  url?: string;
  envData?: Record<string, string>;
}

export interface McpUpdateData extends Partial<McpCreateData> {
  id: string;
}

export interface McpConnectResult {
  success: boolean;
  error?: string;
}
